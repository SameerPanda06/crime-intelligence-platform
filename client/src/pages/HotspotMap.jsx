import { useEffect, useState, useRef, useCallback } from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { getHotspots } from '../api/client';

const KARNATAKA_CENTER = [14.5, 75.7];

// DBSCAN parameter bounds for the tuning controls.
const EPS_MIN = 0.02, EPS_MAX = 0.15, EPS_STEP = 0.005;
const MS_MIN = 3, MS_MAX = 20, MS_STEP = 1;

export default function HotspotMap() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [recomputing, setRecomputing] = useState(false);

  // Live-tunable DBSCAN parameters
  const [eps, setEps] = useState(0.05);
  const [minSamples, setMinSamples] = useState(8);

  const debounceRef = useRef(null);

  const runClustering = useCallback((epsVal, msVal) => {
    setRecomputing(true);
    getHotspots(epsVal, msVal)
      .then((res) => {
        setData(res.data);
        setError(null);
      })
      .catch((err) =>
        setError(err.response?.data?.error || 'Failed to load hotspot data. Is the ML service running?')
      )
      .finally(() => setRecomputing(false));
  }, []);

  // Initial load
  useEffect(() => {
    runClustering(eps, minSamples);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced re-fetch whenever a slider moves (waits until the user pauses)
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runClustering(eps, minSamples);
    }, 400);
    return () => clearTimeout(debounceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eps, minSamples]);

  const resetDefaults = () => {
    setEps(0.05);
    setMinSamples(8);
  };

  // Approximate km for the eps radius (1 deg lat ~ 111 km) - helps users read it
  const epsKm = (eps * 111).toFixed(1);

  if (error) {
    return <div className="error-state">{error}</div>;
  }

  if (!data) {
    return <div className="loading-state">Running DBSCAN clustering…</div>;
  }

  const { hotspots, noisePoints, totalCases } = data;
  const maxCount = hotspots.length ? Math.max(...hotspots.map((h) => h.caseCount)) : 1;

  const getRadius = (count) => 10 + (count / maxCount) * 30;
  const getColor = (count) => {
    const ratio = count / maxCount;
    if (ratio > 0.7) return 'var(--color-alert)';
    if (ratio > 0.4) return 'var(--color-steel)';
    return 'var(--color-normal)';
  };

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">
          DBSCAN clustering / {hotspots.length} hotspots identified / {noisePoints} scattered points excluded
        </div>
        <h2>Hotspot Map</h2>
      </div>

      {/* Live model-tuning panel - the signature of this page: an ML instrument
          the analyst operates, not a static picture. */}
      <div className="dbscan-panel">
        <div className="dbscan-intro">
          <span className="dbscan-title">Tune the clustering model</span>
          <span className="dbscan-help">
            Adjust the DBSCAN parameters and the map re-clusters live.
          </span>
        </div>

        <div className="dbscan-control">
          <div className="dbscan-control-head">
            <label htmlFor="eps">Neighbourhood radius (eps)</label>
            <span className="mono">{eps.toFixed(3)}° ≈ {epsKm} km</span>
          </div>
          <input
            id="eps"
            type="range"
            min={EPS_MIN} max={EPS_MAX} step={EPS_STEP}
            value={eps}
            onChange={(e) => setEps(parseFloat(e.target.value))}
          />
          <div className="dbscan-scale mono"><span>tighter</span><span>looser</span></div>
        </div>

        <div className="dbscan-control">
          <div className="dbscan-control-head">
            <label htmlFor="ms">Minimum cases per cluster</label>
            <span className="mono">{minSamples}</span>
          </div>
          <input
            id="ms"
            type="range"
            min={MS_MIN} max={MS_MAX} step={MS_STEP}
            value={minSamples}
            onChange={(e) => setMinSamples(parseInt(e.target.value))}
          />
          <div className="dbscan-scale mono"><span>permissive</span><span>strict</span></div>
        </div>

        <div className="dbscan-actions">
          <span className={`dbscan-status mono ${recomputing ? 'busy' : ''}`}>
            {recomputing ? 'recomputing…' : 'up to date'}
          </span>
          <button className="dbscan-reset" onClick={resetDefaults}>Reset defaults</button>
        </div>
      </div>

      <div className="overview-grid">
        <div className="card" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
          {recomputing && <div className="map-recompute-veil mono">recomputing…</div>}
          <MapContainer
            center={KARNATAKA_CENTER}
            zoom={7}
            style={{ height: 560, width: '100%' }}
            scrollWheelZoom={true}
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; OpenStreetMap contributors'
            />
            {hotspots.map((h) => (
              <CircleMarker
                key={h.clusterId}
                center={[h.centerLat, h.centerLng]}
                radius={getRadius(h.caseCount)}
                pathOptions={{
                  color: getColor(h.caseCount),
                  fillColor: getColor(h.caseCount),
                  fillOpacity: 0.5,
                  weight: 2,
                }}
              >
                <Popup>
                  <strong>Hotspot #{h.clusterId}</strong>
                  <br />
                  {h.caseCount} cases clustered
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--color-ink-dim)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Model summary
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-ink-dim)' }}>Total cases analyzed</span>
                <span className="mono">{totalCases}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-ink-dim)' }}>Distinct hotspots</span>
                <span className="mono">{hotspots.length}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-ink-dim)' }}>Scattered / non-clustered</span>
                <span className="mono">{noisePoints}</span>
              </div>
            </div>
          </div>

          <div className="card" style={{ flex: 1, overflowY: 'auto' }}>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--color-ink-dim)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Hotspots by volume
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {hotspots.map((h) => (
                <div
                  key={h.clusterId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <span style={{ fontSize: 14 }}>
                    Cluster #{h.clusterId}
                    {h.caseCount === maxCount && (
                      <span className="badge badge-alert" style={{ marginLeft: 8 }}>highest</span>
                    )}
                  </span>
                  <span className="mono" style={{ fontSize: 13, color: 'var(--color-ink-dim)' }}>
                    {h.caseCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}