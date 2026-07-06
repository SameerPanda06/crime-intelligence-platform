"""
VEDA Crime Intelligence - ML Service (lightweight, no scikit-learn)

Hotspot clustering and anomaly detection are implemented in pure
numpy/pandas so the service stays small enough to deploy on Catalyst
AppSail's dev tier (the full scikit-learn + scipy stack was too large for
the instance disk). The algorithms and JSON response shapes are unchanged
from the scikit-learn version, so the frontend needs no modifications.

Dependencies are pre-bundled in the ./deps folder (installed locally before
deploy) so nothing is installed at startup - the app binds its port
immediately, avoiding AppSail health-check timeouts.

Endpoints:
  GET /hotspots   - grid-based DBSCAN clustering of case locations
  GET /anomaly    - robust (median/MAD) statistical anomaly detection on
                    district-month case volumes - fully explainable
  GET /risk-score - transparent, explainable composite risk score per district
"""

import os
import sys

# Make the bundled dependencies in ./deps importable. This lets us ship
# pre-installed packages with the deploy instead of installing at startup.
_DEPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "deps")
if os.path.isdir(_DEPS) and _DEPS not in sys.path:
    sys.path.insert(0, _DEPS)

from collections import defaultdict

import requests
import numpy as np
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)

# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------
_default_origins = "http://localhost:5173"
_origins = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", _default_origins).split(",")
    if o.strip()
]
CORS(app, resources={r"/*": {"origins": _origins}}, supports_credentials=True)

# ---------------------------------------------------------------------------
# Node API config
# ---------------------------------------------------------------------------
NODE_API_BASE = os.getenv(
    "NODE_API_BASE",
    "https://project-rainfall-60076491659.development.catalystserverless.in/server/project_rainfall_function"
)

# Shared secret for service-to-service calls to the Node API. Set as an env
# var on AppSail (INTERNAL_API_KEY); must match the Node function's value.
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")


def _internal_headers():
    return {"X-Internal-Key": INTERNAL_API_KEY} if INTERNAL_API_KEY else {}


# ---------------------------------------------------------------------------
# Security: every data route requires the internal service key. The browser
# never calls this service directly - all traffic comes through the Node API
# gateway, which authenticates the user session first and then forwards the
# request with this key. Only the health check stays public.
# ---------------------------------------------------------------------------
from flask import abort

@app.before_request
def _require_internal_key():
    if request.method == 'OPTIONS':
        return None  # CORS preflight
    if request.path == '/':
        return None  # public health check
    provided = request.headers.get('X-Internal-Key', '')
    if not INTERNAL_API_KEY or provided != INTERNAL_API_KEY:
        abort(401)



# ---------------------------------------------------------------------------
# Data fetch helpers
# ---------------------------------------------------------------------------
def fetch_all_cases():
    resp = requests.get(f'{NODE_API_BASE}/cases/all',
                        headers=_internal_headers(), timeout=60)
    resp.raise_for_status()
    data = resp.json()['data']
    df = pd.DataFrame(data)
    df['crimeRegisteredDate'] = pd.to_datetime(df['crimeRegisteredDate'])
    return df


def fetch_district_summary():
    resp = requests.get(f'{NODE_API_BASE}/districts/summary',
                        headers=_internal_headers(), timeout=30)
    resp.raise_for_status()
    return resp.json()['data']


# ---------------------------------------------------------------------------
# Pure-numpy DBSCAN (grid-accelerated region queries)
# ---------------------------------------------------------------------------
def _dbscan(coords, eps, min_samples):
    """
    Density-based clustering equivalent to sklearn.cluster.DBSCAN for 2-D
    lat/long points. Uses a spatial grid of cell size `eps` so each region
    query only scans the 3x3 block of neighbouring cells (near O(n) overall
    instead of O(n^2)). Returns an int label array; -1 = noise.
    """
    n = len(coords)
    labels = np.full(n, -1, dtype=int)
    if n == 0:
        return labels

    cell = np.floor(coords / eps).astype(int)
    grid = defaultdict(list)
    for i, (cx, cy) in enumerate(cell):
        grid[(cx, cy)].append(i)

    eps2 = eps * eps

    def region(i):
        cx, cy = cell[i]
        out = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get((cx + dx, cy + dy), ()):
                    d0 = coords[i, 0] - coords[j, 0]
                    d1 = coords[i, 1] - coords[j, 1]
                    if d0 * d0 + d1 * d1 <= eps2:
                        out.append(j)
        return out

    visited = np.zeros(n, dtype=bool)
    cid = -1
    for i in range(n):
        if visited[i]:
            continue
        visited[i] = True
        neigh = region(i)
        if len(neigh) < min_samples:
            continue  # not a core point (may still become a border point later)
        cid += 1
        labels[i] = cid
        seeds = list(neigh)
        k = 0
        while k < len(seeds):
            j = seeds[k]
            k += 1
            if not visited[j]:
                visited[j] = True
                jn = region(j)
                if len(jn) >= min_samples:
                    seeds.extend(jn)
            if labels[j] == -1:
                labels[j] = cid
    return labels


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.route('/', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'message': 'VEDA ML Service is running'})


@app.route('/hotspots', methods=['GET'])
def hotspots():
    """
    Grid-based DBSCAN clustering on case lat/long to find spatial hotspots.
    eps = neighborhood radius in degrees (~0.05 deg ~ 5.5km)
    min_samples = minimum cases to form a cluster
    """
    try:
        eps = float(request.args.get('eps', 0.05))
        min_samples = int(request.args.get('min_samples', 8))

        df = fetch_all_cases()
        df = df.dropna(subset=['latitude', 'longitude']).reset_index(drop=True)
        coords = df[['latitude', 'longitude']].values.astype(float)

        if len(coords) == 0:
            return jsonify({'error': 'No coordinate data available'}), 400

        labels = _dbscan(coords, eps, min_samples)
        df['cluster'] = labels

        clusters = []
        for cluster_id in sorted(set(labels)):
            if cluster_id == -1:
                continue
            cluster_points = df[df['cluster'] == cluster_id]
            clusters.append({
                'clusterId': int(cluster_id),
                'caseCount': int(len(cluster_points)),
                'centerLat': float(cluster_points['latitude'].mean()),
                'centerLng': float(cluster_points['longitude'].mean()),
                'districtIds': sorted(set(int(d) for d in cluster_points['districtId'].dropna())),
            })

        clusters.sort(key=lambda c: c['caseCount'], reverse=True)
        noise_count = int((labels == -1).sum())

        return jsonify({
            'totalCases': len(df),
            'hotspotCount': len(clusters),
            'noisePoints': noise_count,
            'hotspots': clusters
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/anomaly', methods=['GET'])
def anomaly():
    """
    Explainable statistical anomaly detection on district-month case counts.

    For each district-month we compute a robust z-score using the median and
    MAD (median absolute deviation) of all district-month counts:

        score = (caseCount - median) / (1.4826 * MAD)

    District-months with unusually HIGH volume score highest. We flag the top
    ~5% (matching the old IsolationForest contamination=0.05). This is fully
    transparent - every flag can be explained as "N standard deviations above
    the typical district-month" - which suits the brief's Explainable AI aim
    better than a black-box model.
    """
    try:
        df = fetch_all_cases()
        df['yearMonth'] = df['crimeRegisteredDate'].dt.to_period('M').astype(str)

        grouped = df.groupby(['districtId', 'yearMonth']).size().reset_index(name='caseCount')
        grouped = grouped.dropna(subset=['districtId'])

        if len(grouped) < 10:
            return jsonify({'error': 'Not enough data points for anomaly detection'}), 400

        counts = grouped['caseCount'].values.astype(float)
        median = float(np.median(counts))
        mad = float(np.median(np.abs(counts - median)))
        # scale MAD to a std-equivalent; fall back to std if MAD is zero
        scale = mad * 1.4826 if mad > 0 else (counts.std() or 1.0)

        grouped['deviationScore'] = (grouped['caseCount'] - median) / scale

        # Flag the top ~5% by positive deviation as anomalies
        n_anom = max(1, int(round(len(grouped) * 0.05)))
        anomalies = grouped.sort_values('deviationScore', ascending=False).head(n_anom).copy()

        # Preserve the previous response shape: keep an 'anomalyScore' field.
        # We negate the deviation so that (like sklearn's decision_function)
        # MORE NEGATIVE = MORE ANOMALOUS, keeping any existing frontend sort order valid.
        result = []
        for _, r in anomalies.iterrows():
            result.append({
                'districtId': int(r['districtId']),
                'yearMonth': r['yearMonth'],
                'caseCount': int(r['caseCount']),
                'anomalyScore': round(float(-r['deviationScore']), 4),
                'deviationScore': round(float(r['deviationScore']), 4),
            })
        # sort ascending by anomalyScore => most anomalous first (same as before)
        result.sort(key=lambda x: x['anomalyScore'])

        return jsonify({
            'totalDistrictMonths': len(grouped),
            'anomaliesDetected': len(result),
            'medianMonthlyCases': median,
            'anomalies': result
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/risk-score', methods=['GET'])
def risk_score():
    """
    Transparent, explainable risk score per district (0-100).
    Weighted composite of named factors, each shown in the response.

    Factors:
      - volumeScore: case count relative to state average
      - severityScore: % of cases in heinous crime subheads
      - trendScore: recent 2-month volume vs prior 2-month volume
    """
    try:
        df = fetch_all_cases()
        district_summary = fetch_district_summary()
        total_cases = sum(d['caseCount'] for d in district_summary)
        avg_cases = total_cases / len(district_summary) if district_summary else 1

        df['yearMonth'] = df['crimeRegisteredDate'].dt.to_period('M')
        max_month = df['yearMonth'].max()
        recent_2mo = [max_month, max_month - 1]
        prior_2mo = [max_month - 2, max_month - 3]

        results = []
        for d in district_summary:
            district_id = d['districtId']
            district_df = df[df['districtId'] == district_id]

            # Factor 1: volume relative to average
            volume_score = min(100, (d['caseCount'] / avg_cases) * 50)

            # Factor 2: severity - % heinous (Murder=1, Attempt to Murder=2 subheads)
            heinous_minor_heads = {1, 2}
            heinous_count = district_df['crimeMinorHeadId'].astype(float).isin(heinous_minor_heads).sum()
            severity_score = min(100, (heinous_count / max(len(district_df), 1)) * 300)

            # Factor 3: recent trend
            recent_count = district_df[district_df['yearMonth'].isin(recent_2mo)].shape[0]
            prior_count = district_df[district_df['yearMonth'].isin(prior_2mo)].shape[0]
            if prior_count > 0:
                trend_score = min(100, max(0, ((recent_count - prior_count) / prior_count) * 100 + 50))
            else:
                trend_score = 50

            composite = round(volume_score * 0.4 + severity_score * 0.3 + trend_score * 0.3, 1)

            results.append({
                'districtId': district_id,
                'districtName': d['districtName'],
                'riskScore': composite,
                'factors': {
                    'volumeScore': round(volume_score, 1),
                    'severityScore': round(severity_score, 1),
                    'trendScore': round(trend_score, 1)
                },
                'caseCount': d['caseCount']
            })

        results.sort(key=lambda r: r['riskScore'], reverse=True)
        return jsonify({'data': results})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


if __name__ == "__main__":
    port = int(os.getenv("X_ZOHO_CATALYST_LISTEN_PORT", 5000))
    app.run(host="0.0.0.0", port=port)