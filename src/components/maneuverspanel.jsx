import { SAT_COLORS } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// ManeuversPanel
// ─────────────────────────────────────────────────────────────────────────────

export default function ManeuversPanel({ maneuverPlans, satNames, astView }) {
  if (!maneuverPlans?.length) {
    return (
      <div style={{ color:'#335566', fontSize:11, padding:20, textAlign:'center' }}>
        No maneuvers defined.<br/>
        <span style={{ fontSize:9, color:'#1e3344' }}>
          Add to your .sat file:<br/><br/>
          <code style={{ color:'#446688', whiteSpace:'pre' }}>
{`ManeuverTo "Alpha":
  to_alt = 600
  to_inc = 55
  note = "raise to 600km, 55° inc"`}
          </code>
        </span>
      </div>
    );
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
      {maneuverPlans.map((plan, pi) => {
        const satIdx  = satNames.indexOf(plan.sat);
        const color   = SAT_COLORS[satIdx % SAT_COLORS.length] || '#00ccff';
        const feasBg  = plan.feasible ? 'rgba(0,200,100,0.07)' : 'rgba(200,50,0,0.07)';
        const feasBdr = plan.feasible ? 'rgba(0,200,100,0.3)' : 'rgba(200,50,0,0.3)';
        const feasCol = plan.feasible ? '#00cc88' : '#ff6644';

        return (
          <div key={pi} style={{ background:'rgba(0,8,22,0.7)', borderRadius:8, border:`1px solid ${color}33`, overflow:'hidden' }}>

            {/* Header */}
            <div style={{ padding:'8px 12px', background:`${color}0d`, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <div style={{ width:8, height:8, borderRadius:'50%', background:color, flexShrink:0 }}/>
              <span style={{ fontSize:12, color, fontWeight:700, fontFamily:'monospace' }}>{plan.sat}</span>
              <span style={{ fontSize:9, color:'#446688' }}>
                {plan.fromAlt.toFixed(0)} km → {plan.toAlt.toFixed(0)} km
                {Math.abs(plan.toInc - plan.fromInc) > 0.01 &&
                  <span style={{ marginLeft:6 }}>· {plan.fromInc.toFixed(1)}° → {plan.toInc.toFixed(1)}°</span>}
              </span>
              <div style={{ marginLeft:'auto', background:feasBg, border:`1px solid ${feasBdr}`, borderRadius:4, padding:'2px 8px', fontSize:9, color:feasCol, fontFamily:'monospace' }}>
                {plan.feasible ? '✓ FEASIBLE' : '✕ INSUFFICIENT FUEL'}
              </div>
            </div>

            {/* Summary stats */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))', gap:6, padding:'10px 12px', borderBottom:'1px solid rgba(0,80,160,0.12)' }}>
              {[
                ['Total Δv',         `${(plan.totalDv*1000).toFixed(2)} m/s`],
                ['Fuel Cost',        `${plan.fuelEstimate.toFixed(1)}%`,  plan.fuelEstimate>80?'#ff6644':plan.fuelEstimate>50?'#ffaa44':'#00cc88'],
                ['Transfer Time',    `${(plan.transferTime*365.25).toFixed(1)} days`],
                ['Altitude Change',  `${(plan.toAlt-plan.fromAlt>0?'+':'')}${(plan.toAlt-plan.fromAlt).toFixed(0)} km`],
                ['Inc Change',       `${Math.abs(plan.toInc-plan.fromInc).toFixed(2)}°`],
                ['Final Orbit',      `${plan.toAlt.toFixed(0)} km × ${plan.toInc.toFixed(1)}°`],
              ].map(([k,v,vc]) => (
                <div key={k} style={{ background:'rgba(0,5,18,0.6)', borderRadius:5, padding:'6px 9px', border:'1px solid rgba(0,80,160,0.1)' }}>
                  <div style={{ fontSize:7, color:'#335566', letterSpacing:1, textTransform:'uppercase', marginBottom:2 }}>{k}</div>
                  <div style={{ fontSize:11, color:vc||color, fontFamily:'monospace', fontWeight:700 }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Burn sequence */}
            <div style={{ padding:'8px 12px' }}>
              <div style={{ fontSize:8, color:'#446688', letterSpacing:1.5, textTransform:'uppercase', marginBottom:6 }}>Burn Sequence</div>
              {plan.burns.map((burn, bi) => (
                <div key={bi} style={{ display:'flex', alignItems:'flex-start', gap:10, marginBottom:6,
                  padding:'7px 10px', background:'rgba(0,5,18,0.5)', borderRadius:5,
                  border:`1px solid ${color}22` }}>
                  {/* Burn number badge */}
                  <div style={{ background:`${color}22`, border:`1px solid ${color}55`, borderRadius:4,
                    width:22, height:22, display:'flex', alignItems:'center', justifyContent:'center',
                    fontSize:10, color, fontWeight:700, flexShrink:0 }}>{bi+1}</div>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:10, color:'#88aacc', fontFamily:'monospace', marginBottom:2 }}>{burn.label}</div>
                    <div style={{ display:'flex', gap:12 }}>
                      <span style={{ fontSize:11, color, fontFamily:'monospace', fontWeight:700 }}>
                        Δv = {(burn.dv*1000).toFixed(2)} m/s
                      </span>
                      <span style={{ fontSize:9, color:'#446688' }}>{burn.note}</span>
                    </div>
                  </div>
                  {/* Δv bar */}
                  <div style={{ width:80, flexShrink:0 }}>
                    <div style={{ height:4, background:'rgba(0,50,100,0.3)', borderRadius:2, overflow:'hidden' }}>
                      <div style={{ height:'100%', width:`${Math.min(100,(burn.dv/plan.totalDv)*100)}%`,
                        background:color, borderRadius:2, transition:'width 0.3s' }}/>
                    </div>
                    <div style={{ fontSize:7, color:'#335566', textAlign:'right', marginTop:2 }}>
                      {((burn.dv/plan.totalDv)*100).toFixed(0)}% of total
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Orbital velocity comparison */}
            <div style={{ padding:'6px 12px 10px', display:'flex', gap:8, flexWrap:'wrap' }}>
              {[
                ['v₁ (initial)', Math.sqrt(398600.4418/(6371+plan.fromAlt))*1000],
                ['vₜ (transfer perigee)', Math.sqrt(398600.4418*2*(6371+plan.toAlt)/((6371+plan.fromAlt)*((6371+plan.fromAlt)+(6371+plan.toAlt))))*1000],
                ['v₂ (final)',   Math.sqrt(398600.4418/(6371+plan.toAlt))*1000],
              ].map(([label, v]) => (
                <div key={label} style={{ background:'rgba(0,5,15,0.5)', borderRadius:4, padding:'4px 8px', border:'1px solid rgba(0,80,160,0.1)' }}>
                  <div style={{ fontSize:7, color:'#335566', letterSpacing:0.8 }}>{label}</div>
                  <div style={{ fontSize:10, color:'#5577aa', fontFamily:'monospace' }}>{(v).toFixed(1)} m/s</div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}