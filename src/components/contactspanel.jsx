import { SAT_COLORS } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// ContactsPanel — shows ground station contact windows, message delivery log,
// and per-GS stats
// ─────────────────────────────────────────────────────────────────────────────

const GS_COLORS = ['#ffcc44','#ff6644','#44ffcc','#ff44cc','#88ff44','#4488ff'];

function gsColor(name, stations) {
  const idx = stations.findIndex(s => s.name === name);
  return GS_COLORS[idx % GS_COLORS.length];
}

export default function ContactsPanel({ contacts, gsMessages, groundStations, satNames, playhead, result }) {
  if (!groundStations?.length) {
    return (
      <div style={{ color:'#335566', fontSize:11, padding:20, textAlign:'center' }}>
        No ground stations defined.<br/>
        <span style={{ fontSize:9, color:'#1e3344' }}>
          Add to your .sat file:<br/><br/>
          <code style={{ color:'#446688' }}>
            GroundStation GS1:<br/>
            {'  '}lat = 28.573<br/>
            {'  '}lon = -80.651<br/>
            {'  '}elevation_min = 5<br/>
            {'  '}on_los_loss = queue<br/>
            {'  '}send "ping" to Alpha at 0.1yr
          </code>
        </span>
      </div>
    );
  }

  const currentTime = result?.histories?.[0]?.[Math.floor(playhead * ((result?.histories?.[0]?.length||1)-1))]?.time || 0;
  const pastContacts = contacts.filter(c => c.startTime <= currentTime);
  const pastMessages = gsMessages.filter(m => m.time <= currentTime);

  // Stats per GS
  const gsStats = groundStations.map(gs => {
    const myContacts = pastContacts.filter(c => c.gs === gs.name);
    const myMsgs     = pastMessages.filter(m => m.gs === gs.name);
    const totalDur   = myContacts.reduce((s,c) => s + (c.endTime - c.startTime), 0);
    return {
      name: gs.name, lat: gs.lat, lon: gs.lon,
      elevation_min: gs.elevation_min,
      on_los_loss: gs.on_los_loss,
      contacts: myContacts.length,
      totalContactTime: totalDur,
      delivered: myMsgs.filter(m=>m.delivered).length,
      dropped: myMsgs.filter(m=>!m.delivered).length,
      queued: myMsgs.filter(m=>m.queued).length,
    };
  });

  const col = (name) => gsColor(name, groundStations);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>

      {/* ── GS Summary Cards ── */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))', gap:8 }}>
        {gsStats.map(gs => (
          <div key={gs.name} style={{ background:'rgba(0,8,20,0.6)', borderRadius:6, border:`1px solid ${col(gs.name)}33`, overflow:'hidden' }}>
            <div style={{ padding:'6px 10px', background:`${col(gs.name)}11`, display:'flex', alignItems:'center', gap:6 }}>
              <div style={{ width:8, height:8, borderRadius:'50%', background:col(gs.name), flexShrink:0 }}/>
              <span style={{ fontSize:11, color:col(gs.name), fontWeight:700, fontFamily:'monospace' }}>{gs.name}</span>
              <span style={{ fontSize:8, color:'#335566', marginLeft:'auto' }}>{gs.on_los_loss === 'queue' ? '📬 queue' : '🗑 drop'}</span>
            </div>
            <div style={{ padding:'6px 10px', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'3px 8px' }}>
              {[
                ['LAT',  `${gs.lat.toFixed(2)}°`],
                ['LON',  `${gs.lon.toFixed(2)}°`],
                ['MIN EL', `${gs.elevation_min}°`],
                ['PASSES', gs.contacts],
                ['CONTACT', `${gs.totalContactTime.toFixed(3)}yr`],
                ['DELIVERED', gs.delivered],
                ['DROPPED', gs.dropped],
                ['QUEUED', gs.queued],
              ].map(([k,v]) => (
                <div key={k}>
                  <div style={{ fontSize:7, color:'#335566', letterSpacing:1 }}>{k}</div>
                  <div style={{ fontSize:10, color:'#88aacc', fontFamily:'monospace' }}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* ── Contact Windows Timeline ── */}
      <div style={{ background:'rgba(0,5,18,0.5)', borderRadius:6, border:'1px solid rgba(0,100,200,0.1)', overflow:'hidden' }}>
        <div style={{ padding:'5px 10px', background:'rgba(0,100,200,0.06)', fontSize:9, color:'#446688', letterSpacing:1.5, textTransform:'uppercase', fontWeight:700 }}>
          Contact Windows — {pastContacts.length} passes
        </div>
        {pastContacts.length === 0 ? (
          <div style={{ padding:12, color:'#1e3344', fontSize:10 }}>No contact windows at current time.</div>
        ) : (
          <div style={{ maxHeight:200, overflowY:'auto' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:9, fontFamily:'monospace' }}>
              <thead>
                <tr style={{ background:'rgba(0,5,15,0.8)' }}>
                  {['GS','SAT','START (yr)','END (yr)','DURATION','MAX EL','MIN DIST'].map(h => (
                    <th key={h} style={{ padding:'4px 8px', color:'#335566', textAlign:'left', fontWeight:400, letterSpacing:0.8 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pastContacts.slice().reverse().map((c, i) => {
                  const satIdx = satNames.indexOf(c.sat);
                  const satColor = SAT_COLORS[satIdx % SAT_COLORS.length];
                  return (
                    <tr key={i} style={{ borderTop:'1px solid rgba(0,50,100,0.15)', background: i%2===0?'rgba(0,5,15,0.3)':'transparent' }}>
                      <td style={{ padding:'3px 8px', color:col(c.gs) }}>{c.gs}</td>
                      <td style={{ padding:'3px 8px', color:satColor }}>{c.sat}</td>
                      <td style={{ padding:'3px 8px', color:'#5577aa' }}>{c.startTime.toFixed(4)}</td>
                      <td style={{ padding:'3px 8px', color:'#5577aa' }}>{c.endTime.toFixed(4)}</td>
                      <td style={{ padding:'3px 8px', color:'#00cc88' }}>{((c.endTime-c.startTime)*365.25).toFixed(1)}d</td>
                      <td style={{ padding:'3px 8px', color:'#ffaa44' }}>{c.maxEl.toFixed(1)}°</td>
                      <td style={{ padding:'3px 8px', color:'#44aaff' }}>{c.minDist.toFixed(0)}km</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Message Delivery Log ── */}
      <div style={{ background:'rgba(0,5,18,0.5)', borderRadius:6, border:'1px solid rgba(0,100,200,0.1)', overflow:'hidden' }}>
        <div style={{ padding:'5px 10px', background:'rgba(0,100,200,0.06)', fontSize:9, color:'#446688', letterSpacing:1.5, textTransform:'uppercase', fontWeight:700 }}>
          GS Message Log — {pastMessages.length} events
        </div>
        {pastMessages.length === 0 ? (
          <div style={{ padding:12, color:'#1e3344', fontSize:10 }}>No messages sent yet.</div>
        ) : (
          <div style={{ maxHeight:220, overflowY:'auto' }}>
            {pastMessages.slice().reverse().map((m, i) => {
              const satIdx = satNames.indexOf(m.sat);
              const satColor = SAT_COLORS[satIdx % SAT_COLORS.length];
              const statusColor = m.delivered ? (m.queued ? '#ffaa44' : '#00cc88') : '#ff6666';
              const statusIcon  = m.delivered ? (m.queued ? '📬' : '✓') : '✕';
              return (
                <div key={i} style={{ padding:'5px 10px', borderTop:'1px solid rgba(0,50,100,0.12)',
                  display:'flex', alignItems:'flex-start', gap:8, background: i%2===0?'rgba(0,5,15,0.2)':'transparent' }}>
                  <span style={{ fontSize:11, flexShrink:0, marginTop:1 }}>{statusIcon}</span>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', gap:6, alignItems:'center', flexWrap:'wrap' }}>
                      <span style={{ fontSize:9, color:col(m.gs), fontFamily:'monospace', fontWeight:700 }}>{m.gs}</span>
                      <span style={{ fontSize:8, color:'#335566' }}>→</span>
                      <span style={{ fontSize:9, color:satColor, fontFamily:'monospace' }}>{m.sat}</span>
                      <span style={{ fontSize:9, color:'#5577aa', fontFamily:'monospace' }}>"{m.event}"</span>
                      <span style={{ fontSize:8, color:'#335566', marginLeft:'auto' }}>T={m.time.toFixed(4)}yr</span>
                    </div>
                    <div style={{ fontSize:8, color:statusColor, marginTop:1 }}>{m.reason}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}