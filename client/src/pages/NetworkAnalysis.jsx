import { useEffect, useState, useCallback } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import { getRepeatOffenders, getNetworkProfile } from '../api/client';

const NODE_COLORS = {
  offender: '#C23B22', // alert red - the person being investigated
  case: '#1E3A5F',     // steel - the case linking people together
  associate: '#3D8361', // normal green - co-accused
};

export default function NetworkAnalysis() {
  const [offenderList, setOffenderList] = useState(null);
  const [selectedName, setSelectedName] = useState(null);
  const [graphData, setGraphData] = useState(null);
  const [loadingGraph, setLoadingGraph] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    getRepeatOffenders(15)
      .then((res) => setOffenderList(res.data.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load offender list'));
  }, []);

  const handleSelect = useCallback((name) => {
    setSelectedName(name);
    setLoadingGraph(true);
    setGraphData(null);
    getNetworkProfile(name)
      .then((res) => {
        // Give case nodes a short, readable label (Case #1, #2, ...) instead
        // of the raw crime id. Offender and associate labels (names) are kept.
        let caseCounter = 0;
        const caseLabels = {};
        const nodes = res.data.nodes.map((n) => {
          if (n.type === 'case') {
            if (!caseLabels[n.id]) {
              caseCounter += 1;
              caseLabels[n.id] = `Case #${caseCounter}`;
            }
            return { ...n, label: caseLabels[n.id] };
          }
          return n; // offender & associate keep their name label
        });
        setGraphData({ nodes, links: res.data.edges });
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load network'))
      .finally(() => setLoadingGraph(false));
  }, []);

  if (error) {
    return <div className="error-state">{error}</div>;
  }

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Criminal network & relationship analysis</div>
        <h2>Network Analysis</h2>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 20, alignItems: 'start' }}>
        <div className="card">
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--color-ink-dim)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Repeat offenders
          </div>
          {!offenderList ? (
            <div className="loading-state" style={{ padding: 20 }}>Loading…</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {offenderList.map((o) => (
                <button
                  key={o.name}
                  onClick={() => handleSelect(o.name)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    border: 'none',
                    borderRadius: 'var(--radius)',
                    background: selectedName === o.name ? 'var(--color-navy)' : 'transparent',
                    color: selectedName === o.name ? 'var(--color-white)' : 'var(--color-ink)',
                    fontSize: 13,
                    textAlign: 'left',
                    transition: 'background 0.15s ease',
                  }}
                >
                  <span>{o.name}</span>
                  <span className="mono" style={{ opacity: 0.7 }}>{o.caseCount}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card" style={{ minHeight: 560, display: 'flex', flexDirection: 'column' }}>
          {!selectedName && (
            <div className="loading-state" style={{ margin: 'auto' }}>
              Select an offender from the list to view their case network
            </div>
          )}

          {selectedName && loadingGraph && (
            <div className="loading-state" style={{ margin: 'auto' }}>Building network graph…</div>
          )}

          {selectedName && graphData && !loadingGraph && (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 16, paddingBottom: 16, borderBottom: '1px solid var(--color-border)' }}>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-ink-dim)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>Subject</div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{selectedName}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-ink-dim)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>Linked cases</div>
                  <div className="mono" style={{ fontSize: 16 }}>{graphData.nodes.filter(n => n.type === 'case').length}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-ink-dim)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>Associates</div>
                  <div className="mono" style={{ fontSize: 16 }}>{graphData.nodes.filter(n => n.type === 'associate').length}</div>
                </div>
                <div style={{ display: 'flex', gap: 12, marginLeft: 'auto', alignItems: 'center' }}>
                  {Object.entries(NODE_COLORS).map(([type, color]) => (
                    <div key={type} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--color-ink-dim)' }}>
                      <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, display: 'inline-block' }} />
                      {type}
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ flex: 1 }}>
                <ForceGraph2D
                  graphData={graphData}
                  nodeLabel="label"
                  nodeColor={(node) => NODE_COLORS[node.type] || '#999'}
                  nodeRelSize={5}
                  linkColor={() => 'rgba(18, 35, 58, 0.15)'}
                  height={460}
                  width={760}
                  cooldownTicks={100}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}