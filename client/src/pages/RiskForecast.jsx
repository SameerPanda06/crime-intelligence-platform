import { useEffect, useState } from 'react';
import { getRiskScores, getSocioEconomic } from '../api/client';

function FactorBar({ label, value }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--color-ink-dim)', marginBottom: 3 }}>
        <span>{label}</span>
        <span className="mono">{value}</span>
      </div>
      <div style={{ height: 5, background: 'var(--color-paper-dim)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(value, 100)}%`, height: '100%', background: 'var(--color-steel)' }} />
      </div>
    </div>
  );
}

// A single socio-economic metric chip.
function SocioMetric({ label, value, suffix }) {
  if (value === undefined || value === null || Number.isNaN(value)) return null;
  return (
    <div className="socio-metric">
      <span className="socio-label">{label}</span>
      <span className="socio-value mono">{value}{suffix}</span>
    </div>
  );
}

export default function RiskForecast() {
  const [data, setData] = useState(null);
  const [socio, setSocio] = useState({});      // keyed by districtId
  const [error, setError] = useState(null);

  useEffect(() => {
    getRiskScores()
      .then((res) => setData(res.data.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load risk scores'));

    // Socio-economic overlay is non-blocking: risk cards still render if it fails.
    getSocioEconomic()
      .then((res) => {
        const map = {};
        (res.data.data || []).forEach((s) => { map[s.districtId] = s; });
        setSocio(map);
      })
      .catch(() => setSocio({}));
  }, []);

  if (error) {
    return <div className="error-state">{error}</div>;
  }

  if (!data) {
    return <div className="loading-state">Computing risk scores…</div>;
  }

  const maxScore = Math.max(...data.map((d) => d.riskScore));
  const hasSocio = Object.keys(socio).length > 0;

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Explainable composite scoring / volume + severity + trend</div>
        <h2>Risk Forecast</h2>
      </div>

      {hasSocio && (
        <div className="synthetic-note mono">
          Socio-economic indicators shown below are synthetic, provided for demonstration context.
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {data.map((d, i) => {
          const s = socio[d.districtId];
          return (
            <div key={d.districtId} className="card risk-card">
              <div className="risk-card-main">
                <div className="mono risk-rank" style={{ color: i === 0 ? 'var(--color-alert)' : 'var(--color-ink-dim)' }}>
                  {String(i + 1).padStart(2, '0')}
                </div>

                <div className="risk-body">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                    <h3 style={{ fontSize: 17 }}>{d.districtName}</h3>
                    {i === 0 && <span className="badge badge-alert">highest risk</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ flex: 1, height: 10, background: 'var(--color-paper-dim)', borderRadius: 5, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${(d.riskScore / maxScore) * 100}%`,
                          height: '100%',
                          background: i === 0 ? 'var(--color-alert)' : 'var(--color-steel)',
                        }}
                      />
                    </div>
                    <span className="mono" style={{ fontSize: 18, fontWeight: 600, minWidth: 50 }}>{d.riskScore}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--color-ink-dim)', marginTop: 4 }}>
                    {d.caseCount} cases
                  </div>
                </div>

                <div className="risk-factors">
                  <FactorBar label="Volume" value={d.factors.volumeScore} />
                  <FactorBar label="Severity" value={d.factors.severityScore} />
                  <FactorBar label="Trend" value={d.factors.trendScore} />
                </div>
              </div>

              {s && (
                <div className="socio-strip">
                  <span className="socio-strip-label mono">Socio-economic context</span>
                  <div className="socio-metrics">
                    <SocioMetric label="Unemployment" value={s.unemploymentRate} suffix="%" />
                    <SocioMetric label="Literacy" value={s.literacyRate} suffix="%" />
                    <SocioMetric label="Urbanisation" value={s.urbanizationRate} suffix="%" />
                    <SocioMetric label="Pop. density" value={s.populationDensity} suffix="/km²" />
                    <SocioMetric label="Migration idx" value={s.migrationIndex} suffix="" />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}