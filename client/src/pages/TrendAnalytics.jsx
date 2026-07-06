import { useEffect, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line,
} from 'recharts';
import { getTrends, getAnomalies } from '../api/client';

// District id -> name, so anomaly rows read in plain language.
const DISTRICT_NAMES = {
  1: 'Bengaluru Urban', 2: 'Mysuru', 3: 'Mangaluru', 4: 'Belagavi',
  5: 'Kalaburagi', 6: 'Hubballi-Dharwad', 7: 'Ballari', 8: 'Shivamogga',
  9: 'Tumakuru', 10: 'Udupi', 11: 'Vijayapura', 12: 'Davanagere',
};

// Custom dot renderer. IMPORTANT: recharts calls this for every point and
// expects a valid SVG element (or null). Returning a fragment or an element
// with invalid coords produces stray artifacts, so we guard hard:
//  - bail out (return null) if cx/cy are not finite numbers
//  - anomaly points get an alert marker; normal points a small steel dot
const renderDot = (props) => {
  const { cx, cy, payload, index } = props;
  if (typeof cx !== 'number' || typeof cy !== 'number' || Number.isNaN(cx) || Number.isNaN(cy)) {
    return null;
  }
  const isAnomaly = payload && payload.isAnomaly;
  const key = `dot-${index}`;
  if (isAnomaly) {
    return (
      <g key={key}>
        <circle cx={cx} cy={cy} r={7} fill="var(--color-alert)" opacity={0.22} />
        <circle cx={cx} cy={cy} r={4} fill="var(--color-alert)" stroke="#fff" strokeWidth={1.5} />
      </g>
    );
  }
  return <circle key={key} cx={cx} cy={cy} r={3} fill="var(--color-steel)" />;
};

export default function TrendAnalytics() {
  const [data, setData] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    getTrends()
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load trend data'));

    getAnomalies()
      .then((res) => setAnomalies(res.data.anomalies || []))
      .catch(() => setAnomalies([]));
  }, []);

  if (error) {
    return <div className="error-state">{error}</div>;
  }
  if (!data) {
    return <div className="loading-state">Loading trend data…</div>;
  }

  const { totalCases, crimeTypeDistribution, monthlyTrend } = data;

  // Months containing at least one flagged district-month anomaly.
  const anomalyMonths = new Set(anomalies.map((a) => a.yearMonth));
  const monthlyWithFlags = (monthlyTrend || []).map((m) => ({
    ...m,
    isAnomaly: anomalyMonths.has(m.month),
  }));

  const topAnomalies = [...anomalies]
    .sort((a, b) => a.anomalyScore - b.anomalyScore)
    .slice(0, 6);

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">{totalCases.toLocaleString()} cases / statewide</div>
        <h2>Trend Analytics</h2>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="card">
          <div className="chart-head-row">
            <div className="chart-label">Monthly case volume</div>
            <div className="anomaly-legend mono">
              <span className="dot-anomaly" /> model-flagged anomaly month
            </div>
          </div>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={monthlyWithFlags} margin={{ top: 10, right: 20, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fontFamily: 'var(--font-mono)' }} />
              <YAxis tick={{ fontSize: 11, fontFamily: 'var(--font-mono)' }} />
              <Tooltip
                contentStyle={{ fontFamily: 'var(--font-body)', fontSize: 13, border: '1px solid var(--color-border)', borderRadius: 4 }}
              />
              <Line
                type="monotone"
                dataKey="count"
                stroke="var(--color-steel)"
                strokeWidth={2}
                dot={renderDot}
                activeDot={{ r: 5, fill: 'var(--color-alert)' }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {topAnomalies.length > 0 && (
          <div className="card anomaly-panel">
            <div className="chart-label" style={{ marginBottom: 12 }}>
              Detected anomalies
              <span className="anomaly-sub"> — district-months with statistically unusual volume</span>
            </div>
            <div className="anomaly-explainer">
              The detector compares each district's monthly caseload against the
              statewide median using a robust z-score. Months far above the norm
              are flagged automatically — no threshold is hand-set.
            </div>
            <div className="anomaly-rows">
              {topAnomalies.map((a, i) => {
                const name = DISTRICT_NAMES[a.districtId] || `District ${a.districtId}`;
                const z = Math.abs(a.deviationScore ?? a.anomalyScore).toFixed(1);
                const isTop = i === 0;
                return (
                  <div key={`${a.districtId}-${a.yearMonth}`} className={`anomaly-row ${isTop ? 'top' : ''}`}>
                    <span className="anomaly-rank mono">{i + 1}</span>
                    <span className="anomaly-place">{name}</span>
                    <span className="anomaly-month mono">{a.yearMonth}</span>
                    <span className="anomaly-count mono">{a.caseCount} cases</span>
                    <span className="anomaly-z">
                      <span className="badge badge-alert">{z}σ above normal</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="card">
          <div className="chart-label" style={{ marginBottom: 16 }}>Crime type distribution</div>
          <ResponsiveContainer width="100%" height={380}>
            <BarChart data={crimeTypeDistribution} layout="vertical" margin={{ left: 40 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fontFamily: 'var(--font-mono)' }} />
              <YAxis
                type="category"
                dataKey="crimeType"
                tick={{ fontSize: 12 }}
                width={130}
              />
              <Tooltip
                contentStyle={{ fontFamily: 'var(--font-body)', fontSize: 13, border: '1px solid var(--color-border)', borderRadius: 4 }}
              />
              <Bar dataKey="count" fill="var(--color-steel)" radius={[0, 3, 3, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}