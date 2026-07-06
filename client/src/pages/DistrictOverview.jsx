import { useEffect, useState, useRef } from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { getDistrictSummary, getRiskScores } from '../api/client';

// District center coordinates - matches the synthetic data generator's
// district centers, so map circles line up with where the case data lives.
const DISTRICT_CENTERS = {
  1: { lat: 12.9716, lng: 77.5946 },
  2: { lat: 12.2958, lng: 76.6394 },
  3: { lat: 12.9141, lng: 74.8560 },
  4: { lat: 15.8497, lng: 74.4977 },
  5: { lat: 17.3297, lng: 76.8343 },
  6: { lat: 15.3647, lng: 75.1240 },
  7: { lat: 15.1394, lng: 76.9214 },
  8: { lat: 13.9299, lng: 75.5681 },
  9: { lat: 13.3392, lng: 77.1139 },
  10: { lat: 13.3409, lng: 74.7421 },
  11: { lat: 16.8302, lng: 75.7100 },
  12: { lat: 14.4644, lng: 75.9932 },
};

const KARNATAKA_CENTER = [14.5, 75.7];

// Small helper component: pans/zooms the map when a district is selected.
function MapFocus({ districtId }) {
  const map = useMap();
  useEffect(() => {
    if (districtId && DISTRICT_CENTERS[districtId]) {
      const c = DISTRICT_CENTERS[districtId];
      map.flyTo([c.lat, c.lng], 9, { duration: 0.8 });
    }
  }, [districtId, map]);
  return null;
}

export default function DistrictOverview() {
  const [districts, setDistricts] = useState(null);
  const [topRisk, setTopRisk] = useState(null);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    getDistrictSummary()
      .then((res) => setDistricts(res.data.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load district data'));

    // Highest-risk district comes from the ML risk model (via the Node proxy).
    // Non-blocking: if it fails, the KPI simply falls back to highest volume.
    getRiskScores()
      .then((res) => {
        const data = res.data.data;
        if (data && data.length) setTopRisk(data[0]);
      })
      .catch(() => setTopRisk(null));
  }, []);

  if (error) {
    return <div className="error-state">{error}</div>;
  }

  if (!districts) {
    return <div className="loading-state">Loading district data…</div>;
  }

  const maxCount = Math.max(...districts.map((d) => d.caseCount));
  const totalCases = districts.reduce((sum, d) => sum + d.caseCount, 0);
  const sortedByCount = [...districts].sort((a, b) => b.caseCount - a.caseCount);
  const topDistrict = sortedByCount[0];
  const avgCases = Math.round(totalCases / districts.length);

  const getRadius = (count) => 8 + (count / maxCount) * 22;
  const getColor = (count) => {
    const ratio = count / maxCount;
    if (ratio > 0.7) return 'var(--color-alert)';
    if (ratio > 0.4) return 'var(--color-steel)';
    return 'var(--color-normal)';
  };

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Statewide command view / SCRB</div>
        <h2>District Overview</h2>
      </div>

      {/* KPI command strip - the signature element that distinguishes this
          administrative dashboard from the ML-driven Hotspot Map. */}
      <div className="kpi-strip">
        <div className="kpi">
          <div className="kpi-label">Total cases</div>
          <div className="kpi-value">{totalCases.toLocaleString()}</div>
          <div className="kpi-sub">across {districts.length} districts</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Districts monitored</div>
          <div className="kpi-value">{districts.length}</div>
          <div className="kpi-sub">Karnataka jurisdictions</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Highest caseload</div>
          <div className="kpi-value">{topDistrict.caseCount}</div>
          <div className="kpi-sub">{topDistrict.districtName}</div>
        </div>
        <div className="kpi kpi-alert">
          <div className="kpi-label">Highest risk district</div>
          <div className="kpi-value">{topRisk ? topRisk.districtName : topDistrict.districtName}</div>
          <div className="kpi-sub">
            {topRisk ? `risk score ${topRisk.riskScore}` : 'awaiting model'}
          </div>
        </div>
      </div>

      <div className="overview-grid">
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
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
            <MapFocus districtId={selectedId} />
            {districts.map((d) => {
              const center = DISTRICT_CENTERS[d.districtId];
              if (!center) return null;
              const isSel = d.districtId === selectedId;
              return (
                <CircleMarker
                  key={d.districtId}
                  center={[center.lat, center.lng]}
                  radius={getRadius(d.caseCount)}
                  pathOptions={{
                    color: getColor(d.caseCount),
                    fillColor: getColor(d.caseCount),
                    fillOpacity: isSel ? 0.85 : 0.55,
                    weight: isSel ? 4 : 2,
                  }}
                  eventHandlers={{ click: () => setSelectedId(d.districtId) }}
                >
                  <Popup>
                    <strong>{d.districtName}</strong>
                    <br />
                    {d.caseCount} cases
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>
        </div>

        <div className="card overview-table">
          <div className="table-head">
            <span>District ranking</span>
            <span className="mono">cases</span>
          </div>
          <div className="table-rows">
            {sortedByCount.map((d, i) => {
              const isSel = d.districtId === selectedId;
              const barPct = (d.caseCount / maxCount) * 100;
              return (
                <button
                  key={d.districtId}
                  className={`table-row ${isSel ? 'sel' : ''}`}
                  onClick={() => setSelectedId(d.districtId)}
                >
                  <span className="rank mono">{i + 1}</span>
                  <span className="dname">{d.districtName}</span>
                  <span className="bar-wrap">
                    <span
                      className="bar"
                      style={{
                        width: `${barPct}%`,
                        background: getColor(d.caseCount),
                      }}
                    />
                  </span>
                  <span className="count mono">{d.caseCount}</span>
                </button>
              );
            })}
          </div>
          <div className="table-foot mono">
            state average {avgCases} cases / district
          </div>
        </div>
      </div>
    </div>
  );
}