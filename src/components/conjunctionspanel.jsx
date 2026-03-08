import { SAT_COLORS } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// ConjunctionsPanel
// ─────────────────────────────────────────────────────────────────────────────

const RISK_META = {
  CRITICAL: { color:'#ff3333', bg:'rgba(200,0,0,0.12)',   icon:'🔴', desc:'< 1 km — immediate collision risk' },
  HIGH:     { color:'#ff8800', bg:'rgba(200,100,0,0.10)', icon:'🟠', desc:'1–10 km — maneuver recommended' },
  MEDIUM:   { color:'#ffcc00', bg:'rgba(200,180,0,0.08)', icon:'🟡', desc:'10–25 km — monitor closely' },
  LOW:      { color:'#44cc88', bg:'rgba(0,180,100,0.07)', icon:'🟢', desc:'25–50 km — within threshold' },
};

export default function ConjunctionsPanel({ conjunctions, satNames, playhead, result }) {
  if (!conjunctions) return null;

  const currentTime = result?.histories?.[0]?.[Math.floor(playhead * ((result?.histories?.[0]?.length||1)-1))]?.time || 0;
  const visible = conjunctions.filter(c => c.time <= currentTime);

  // Summary counts
  const counts = { CRITICAL:0, HIGH:0, MEDIUM:0, LOW:0 };
  visible.forEach(c => counts[c.risk]++);

  if (satNames.length < 2) {
    return (
      <div style={{ color:'#335566', fontSize:11, padding:20, textAlign:'center' }}>
        Conjunction detection requires 2+ satellites.
      </div>
    );
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>

      {/* ── Risk summary strip ── */}
      <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
        {Object.entries(RISK_META).map(([risk, meta]) => (
          <div key={risk} style={{ flex:1, minWidth:100, background:meta.bg, border:`1px solid ${meta.color}44`,
            borderRadius:6, padding:'8px 12px', textAlign:'center' }}>
            <div style={{ fontSize:16 }}>{meta.icon}</div>
            <div style={{ fontSize:18, color:meta.color, fontFamily:'monospace', fontWeight:700 }}>{counts[risk]}</div>
            <div style={{ fontSize:8, color:meta.color+'aa', letterSpacing:1, textTransform:'uppercase' }}>{risk}</div>
            <div style={{ fontSize:7, color:'#335566', marginTop:2 }}>{meta.desc}</div>
          </div>
        ))}
      </div>

      {/* ── Distance between all pairs over time (mini sparkline) ── */}
      {satNames.length >= 2 && result && (
        <div style={{ background:'rgba(0,5,18,0.5)', borderRadius:6, border:'1px solid rgba(0,100,200,0.1)', padding:'8px 12px' }}>
          <div style={{ fontSize:8, color:'#446688', letterSpacing:1.5, textTransform:'uppercase', marginBottom:8 }}>
            Inter-Satellite Distance Over Time
          </div>
          <PairDistanceChart histories={result.histories} satNames={satNames} playhead={playhead} threshold={50}/>
        </div>
      )}

      {/* ── Conjunction events table ── */}
      <div style={{ background:'rgba(0,5,18,0.5)', borderRadius:6, border:'1px solid rgba(0,100,200,0.1)', overflow:'hidden' }}>
        <div style={{ padding:'5px 12px', background:'rgba(0,100,200,0.06)', fontSize:9, color:'#446688',
          letterSpacing:1.5, textTransform:'uppercase', fontWeight:700, display:'flex', justifyContent:'space-between' }}>
          <span>Conjunction Events — {visible.length} detected</span>
          <span style={{ color:'#335566' }}>threshold: 50 km</span>
        </div>

        {visible.length === 0 ? (
          <div style={{ padding:16, color:'#1e3344', fontSize:10, textAlign:'center' }}>
            No conjunctions detected at current time.
            {conjunctions.length > 0 && <span style={{ color:'#335566' }}> ({conjunctions.length} total in simulation — advance timeline)</span>}
          </div>
        ) : (
          <div style={{ overflowX:'auto' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:9, fontFamily:'monospace' }}>
              <thead>
                <tr style={{ background:'rgba(0,5,15,0.8)' }}>
                  {['RISK','SAT A','SAT B','TIME (yr)','MIN DIST','RELATIVE VEL','ACTION'].map(h => (
                    <th key={h} style={{ padding:'5px 10px', color:'#335566', textAlign:'left', fontWeight:400, letterSpacing:0.8, whiteSpace:'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((c, i) => {
                  const meta   = RISK_META[c.risk];
                  const satAi  = satNames.indexOf(c.satA);
                  const satBi  = satNames.indexOf(c.satB);
                  const colA   = SAT_COLORS[satAi % SAT_COLORS.length];
                  const colB   = SAT_COLORS[satBi % SAT_COLORS.length];
                  // Approximate relative velocity from histories at closest approach frame
                  const frameA = result?.histories?.[satAi]?.find(f => Math.abs(f.time - c.time) < 0.001);
                  const frameB = result?.histories?.[satBi]?.find(f => Math.abs(f.time - c.time) < 0.001);
                  const relVel = frameA && frameB
                    ? Math.sqrt((frameA.vx-frameB.vx)**2+(frameA.vy-frameB.vy)**2+(frameA.vz-frameB.vz)**2).toFixed(2)
                    : '—';
                  const action = c.risk==='CRITICAL'?'MANEUVER NOW':c.risk==='HIGH'?'Plan avoidance':c.risk==='MEDIUM'?'Monitor':'Log only';

                  return (
                    <tr key={i} style={{ borderTop:'1px solid rgba(0,50,100,0.15)', background: i%2===0?'rgba(0,5,15,0.3)':'transparent' }}>
                      <td style={{ padding:'5px 10px' }}>
                        <span style={{ background:meta.bg, border:`1px solid ${meta.color}44`, borderRadius:3,
                          padding:'1px 6px', color:meta.color, fontSize:8, fontWeight:700 }}>
                          {meta.icon} {c.risk}
                        </span>
                      </td>
                      <td style={{ padding:'5px 10px', color:colA }}>{c.satA}</td>
                      <td style={{ padding:'5px 10px', color:colB }}>{c.satB}</td>
                      <td style={{ padding:'5px 10px', color:'#5577aa' }}>{c.time.toFixed(4)}</td>
                      <td style={{ padding:'5px 10px' }}>
                        <span style={{ color:meta.color, fontWeight:700 }}>{c.minDist.toFixed(2)}</span>
                        <span style={{ color:'#335566' }}> km</span>
                      </td>
                      <td style={{ padding:'5px 10px', color:'#5577aa' }}>{relVel} km/s</td>
                      <td style={{ padding:'5px 10px', color:meta.color, fontSize:8 }}>{action}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Future conjunctions (beyond current time) ── */}
      {conjunctions.length > visible.length && (
        <div style={{ background:'rgba(0,5,18,0.4)', borderRadius:6, border:'1px solid rgba(0,100,200,0.08)', padding:'8px 12px' }}>
          <div style={{ fontSize:8, color:'#335566', letterSpacing:1.2, textTransform:'uppercase', marginBottom:6 }}>
            Upcoming — {conjunctions.length - visible.length} future events
          </div>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            {conjunctions.filter(c=>c.time>currentTime).map((c,i) => {
              const meta=RISK_META[c.risk];
              return (
                <div key={i} style={{ background:meta.bg, border:`1px solid ${meta.color}33`, borderRadius:4, padding:'4px 8px', fontSize:9, fontFamily:'monospace' }}>
                  {meta.icon} {c.satA}↔{c.satB} @ T={c.time.toFixed(3)}yr · {c.minDist.toFixed(1)}km
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Inline mini chart: distance between every satellite pair over time ──
function PairDistanceChart({ histories, satNames, playhead, threshold }) {
  if (!histories?.length || satNames.length < 2) return null;

  const W = 500, H = 80;
  const pairs = [];
  for (let a=0; a<satNames.length; a++)
    for (let b=a+1; b<satNames.length; b++)
      pairs.push([a, b]);

  const frameCount = histories[0].length;
  const endIdx     = Math.floor(playhead * frameCount);
  const maxDist    = 500; // km display cap

  // Build SVG paths
  const pairPaths = pairs.map(([a, b]) => {
    const pts = [];
    for (let fi=0; fi<endIdx; fi++) {
      const fa=histories[a][fi], fb=histories[b][fi];
      if (!fa||!fb) continue;
      const dx=fa.x-fb.x, dy=fa.y-fb.y, dz=fa.z-fb.z;
      const dist=Math.min(Math.sqrt(dx*dx+dy*dy+dz*dz), maxDist);
      const x = (fi/frameCount)*W;
      const y = H - (dist/maxDist)*H;
      pts.push(`${x},${y}`);
    }
    return pts;
  });

  const colA = (pi) => SAT_COLORS[pairs[pi][0] % SAT_COLORS.length];
  const threshY = H - (threshold/maxDist)*H;
  const playX   = (endIdx/frameCount)*W;

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display:'block', borderRadius:4, background:'rgba(0,3,12,0.5)' }}>
      {/* Grid */}
      {[0,100,200,300,400,500].map(km => {
        const y=H-(km/maxDist)*H;
        return <line key={km} x1={0} y1={y} x2={W} y2={y} stroke="rgba(0,80,160,0.12)" strokeWidth={0.5}/>;
      })}
      {/* Threshold line */}
      <line x1={0} y1={threshY} x2={W} y2={threshY} stroke="#ff6644" strokeWidth={1} strokeDasharray="4 3" opacity={0.5}/>
      <text x={4} y={threshY-3} fill="#ff6644" fontSize={7} opacity={0.7}>{threshold}km threshold</text>
      {/* Distance traces */}
      {pairPaths.map((pts, pi) => pts.length > 1 && (
        <polyline key={pi} points={pts.join(' ')} fill="none"
          stroke={colA(pi)} strokeWidth={1.2} opacity={0.8}/>
      ))}
      {/* Playhead */}
      <line x1={playX} y1={0} x2={playX} y2={H} stroke="#00aaff" strokeWidth={1} opacity={0.6}/>
      {/* Legend */}
      {pairs.map(([a,b], pi) => (
        <text key={pi} x={W-4} y={12+pi*11} textAnchor="end" fill={colA(pi)} fontSize={7}>
          {satNames[a]}↔{satNames[b]}
        </text>
      ))}
      {/* Y axis labels */}
      <text x={3} y={H-2}  fill="#335566" fontSize={7}>0</text>
      <text x={3} y={H/2}  fill="#335566" fontSize={7}>{maxDist/2}km</text>
      <text x={3} y={10}   fill="#335566" fontSize={7}>{maxDist}km</text>
    </svg>
  );
}