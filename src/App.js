import { useState, useCallback, useEffect, useRef } from "react";
import { DEFAULT_FILES, LS_KEY, SAT_COLORS } from './constants.js';
import { compileSatScriptFS } from './compiler/compiler.js';
import { createRuntime } from './compiler/runtime.js';
import { parseGroundStations } from './compiler/gsparser.js';
import { processGroundStations } from './utils/gsruntime.js';
import { exportCSV } from './utils/exportCSV.js';
import FileTree from './components/filetree.jsx';
import SatEditor from './components/sateditor.jsx';
import MiniChart from './components/minichart.jsx';
import OrbitCanvas2D from './components/orbitcanvas2d.jsx';
import OrbitCanvas3D from './components/orbitcanvas3d.jsx';
import GroundTrack from './components/groundtrack.jsx';
import ContactsPanel from './components/contactspanel.jsx';
import ManeuversPanel from './components/maneuverspanel.jsx';
import ConjunctionsPanel from './components/conjunctionspanel.jsx';

const GS_COLORS = ['#ffcc44','#ff6644','#44ffcc','#ff44cc','#88ff44','#4488ff'];

function StatCard({ label, value, unit='', color='#00e5ff' }) {
  return (
    <div style={{ background:'rgba(0,18,38,0.6)', border:`1px solid ${color}22`, borderRadius:6, padding:'6px 10px', minWidth:82 }}>
      <div style={{ fontSize:8, color:'#557799', fontFamily:'monospace', textTransform:'uppercase', letterSpacing:1 }}>{label}</div>
      <div style={{ fontSize:13, color, fontFamily:'monospace', fontWeight:700, marginTop:1 }}>
        {typeof value === 'number' ? value.toFixed(3) : value}{unit}
      </div>
    </div>
  );
}

const btnBase = {
  background:'none', border:'1px solid rgba(0,150,255,0.18)', color:'#446688',
  borderRadius:4, cursor:'pointer', fontFamily:'monospace', fontSize:12, padding:'2px 6px', lineHeight:1
};

const OUTPUT_TABS = ['orbit2d','orbit3d','ground','contacts','maneuvers','conjunctions','charts','telemetry','logs','ast'];

export default function SatSimIDE() {
  const [files,          setFiles]          = useState(() => { try { const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : DEFAULT_FILES; } catch { return DEFAULT_FILES; }});
  const [activeFile,     setActiveFile]     = useState('main.sat');
  const [openTabs,       setOpenTabs]       = useState(['main.sat']);
  const [result,         setResult]         = useState(null);
  const [error,          setError]          = useState(null);
  const [isRunning,      setIsRunning]      = useState(false);
  const [activeTab,      setActiveTab]      = useState('orbit2d');
  const [activeSat,      setActiveSat]      = useState(0);
  const [msgSat,         setMsgSat]         = useState('Alpha');
  const [msgEvent,       setMsgEvent]       = useState('attitude_correct');
  const [msgTime,        setMsgTime]        = useState('0.5');
  const [msgData,        setMsgData]        = useState('{"rpm":100,"side":1}');
  const [playhead,       setPlayhead]       = useState(1.0);
  const [astView,        setAstView]        = useState(null);
  const [saved,          setSaved]          = useState(false);
  const [playing,        setPlaying]        = useState(false);
  const [playSpeed,      setPlaySpeed]      = useState(1);
  const [groundStations, setGroundStations] = useState([]);
  const [gsResult,       setGsResult]       = useState(null);
  const playRef = useRef(null);

  // ── Playback ticker ──
  useEffect(() => {
    if (!playing || !result) return;
    const totalFrames = result.histories[0]?.length || 1000;
    const stepPerFrame = playSpeed / (totalFrames * 0.5);
    playRef.current = setInterval(() => {
      setPlayhead(ph => {
        const next = ph + stepPerFrame;
        if (next >= 1.0) { setPlaying(false); return 1.0; }
        return next;
      });
    }, 16);
    return () => clearInterval(playRef.current);
  }, [playing, result, playSpeed]);

  const totalFrames  = result?.histories?.[0]?.length || 1;
  const currentFrame = Math.min(Math.floor(playhead * (totalFrames - 1)), totalFrames - 1);
  const STEP         = 1 / (totalFrames - 1);

  const jumpStart    = () => { setPlaying(false); setPlayhead(0); };
  const jumpEnd      = () => { setPlaying(false); setPlayhead(1); };
  const stepBackward = () => { setPlaying(false); setPlayhead(ph => Math.max(0, ph - STEP)); };
  const stepForward  = () => { setPlaying(false); setPlayhead(ph => Math.min(1, ph + STEP)); };
  const togglePlay   = () => { if (playhead >= 1.0) setPlayhead(0); setPlaying(p => !p); };

  const saveWorkspace = useCallback(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(files)); setSaved(true); setTimeout(() => setSaved(false), 1500); } catch {}
  }, [files]);

  const loadDefault = () => { if (window.confirm('Reset to default workspace?')) setFiles(DEFAULT_FILES); };

  const openFile  = p   => { setActiveFile(p); setOpenTabs(t => t.includes(p) ? t : [...t, p]); };
  const closeTab  = (p, e) => {
    e.stopPropagation();
    const n = openTabs.filter(t => t !== p);
    setOpenTabs(n.length ? n : ['main.sat']);
    if (activeFile === p) setActiveFile(n[n.length - 1] || 'main.sat');
  };
  const updateFile = (p, v) => setFiles(f => ({ ...f, [p]: v }));

  const newFile = p => {
    if (!p.endsWith('.sat')) p += '.sat';
    const nm = p.split('/').pop().replace('.sat', '');
    setFiles(f => ({ ...f, [p]: `# ${p}\n\nNew Module ${nm.charAt(0).toUpperCase() + nm.slice(1)}:\n  method(param)\n    self.v[x] += param\n` }));
    openFile(p);
  };
  const deleteFile = p => {
    if (p === 'main.sat') return;
    setFiles(f => { const n = { ...f }; delete n[p]; return n; });
    setOpenTabs(t => { const n = t.filter(x => x !== p); return n.length ? n : ['main.sat']; });
    if (activeFile === p) setActiveFile('main.sat');
  };
  const renameFile = (old, nv) => {
    if (old === 'main.sat' || !nv.trim()) return;
    const dir = old.includes('/') ? old.replace(/\/[^/]+$/, '') : '';
    const np  = (dir ? `${dir}/` : '') + (!nv.endsWith('.sat') ? nv + '.sat' : nv);
    setFiles(f => { const n = { ...f }; n[np] = n[old]; delete n[old]; return n; });
    setOpenTabs(t => t.map(x => x === old ? np : x));
    if (activeFile === old) setActiveFile(np);
  };

  // ── Run simulation ──
  const runSimulation = useCallback(() => {
    setIsRunning(true); setError(null); setPlaying(false);
    try {
      const allSrc = Object.values(files).join('\n');
      const gs = parseGroundStations(allSrc);
      setGroundStations(gs);

      const ast = compileSatScriptFS(files, 'main.sat');
      setAstView(ast);

      const rt  = createRuntime(ast);
      const res = rt.simulate();
      setResult(res);

      const gsRes = processGroundStations(gs, res.histories, res.satNames);
      setGsResult(gsRes);

      // Append GS log entries
      if (gsRes.gsMessages.length > 0) {
        gsRes.gsMessages.forEach(m => {
          const status = m.delivered ? (m.queued ? 'QUEUED→DELIVERED' : 'DELIVERED') : 'DROPPED';
          res.logs.push(`[GS:${m.gs}→${m.sat}] "${m.event}" T=${m.time.toFixed(3)}yr [${status}] ${m.reason}`);
        });
      }
      setPlayhead(0);
      setActiveSat(0);
    } catch (e) { setError(e.message); }
    setIsRunning(false);
  }, [files]);

  const addMessage = () => {
    const line = `send_message("${msgSat}", "${msgEvent}", ${parseFloat(msgTime) || 0}, ${msgData})`;
    const src   = files['main.sat'] || '';
    const lines = src.split('\n');
    const li    = lines.reduce((a, l, i) => l.trim().startsWith('send_message') ? i : a, -1);
    const si    = lines.findIndex(l => l.trim().startsWith('Simulate'));
    lines.splice(li >= 0 ? li + 1 : si >= 0 ? si + 1 : 3, 0, line);
    updateFile('main.sat', lines.join('\n'));
    if (activeFile !== 'main.sat') openFile('main.sat');
  };

  const h         = result ? result.histories[activeSat] : null;
  const frameData = h ? h[Math.min(Math.floor(playhead * (h.length - 1)), h.length - 1)] : null;

  // Tab badge counts
  const tabBadge = tab => {
    if (tab === 'conjunctions' && result?.conjunctions?.length) return result.conjunctions.length;
    if (tab === 'contacts'     && gsResult?.contacts?.length)   return gsResult.contacts.length;
    if (tab === 'maneuvers'    && result?.maneuverPlans?.length) return result.maneuverPlans.length;
    return null;
  };

  return (
    <div style={{ height:'100vh', background:'#030810', color:'#c8d8e8', fontFamily:"'JetBrains Mono','Fira Code',monospace", display:'flex', flexDirection:'column', overflow:'hidden' }}>

      {/* ── HEADER ── */}
      <div style={{ background:'rgba(0,10,26,0.98)', borderBottom:'1px solid rgba(0,200,255,0.09)', padding:'8px 16px', display:'flex', alignItems:'center', gap:12, flexShrink:0 }}>
        <svg width="20" height="20" viewBox="0 0 28 28">
          <circle cx="14" cy="14" r="4" fill="#00e5ff"/>
          <ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5"/>
          <ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5" transform="rotate(60 14 14)"/>
          <ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5" transform="rotate(120 14 14)"/>
        </svg>
        <span style={{ fontSize:14, fontWeight:800, color:'#00e5ff', letterSpacing:2 }}>SCOPE</span>
        <span style={{ fontSize:8, color:'#1e3a55', letterSpacing:1.5 }}>Satellite Cybersecurity Operations and Penetrations Engine</span>
        <div style={{ flex:1 }}/>
        <button onClick={loadDefault} style={{ background:'none', border:'1px solid rgba(0,100,200,0.2)', color:'#446688', padding:'5px 10px', borderRadius:4, cursor:'pointer', fontFamily:'monospace', fontSize:9 }}>RESET</button>
        <button onClick={saveWorkspace} style={{ background:saved?'rgba(0,200,100,0.15)':'rgba(0,100,200,0.12)', border:`1px solid ${saved?'rgba(0,200,100,0.4)':'rgba(0,150,255,0.2)'}`, color:saved?'#00cc88':'#5588cc', padding:'5px 10px', borderRadius:4, cursor:'pointer', fontFamily:'monospace', fontSize:9, transition:'all 0.3s' }}>
          {saved ? '✓ SAVED' : 'SAVE'}
        </button>
        {result && <button onClick={() => exportCSV(result.histories, result.satNames)} style={{ background:'rgba(100,80,0,0.15)', border:'1px solid rgba(200,160,0,0.25)', color:'#aa8822', padding:'5px 10px', borderRadius:4, cursor:'pointer', fontFamily:'monospace', fontSize:9 }}>⬇ CSV</button>}
        <button onClick={runSimulation} disabled={isRunning}
          style={{ background:isRunning?'rgba(0,200,100,0.06)':'rgba(0,200,100,0.14)', border:'1px solid rgba(0,200,100,0.4)', color:'#00cc88', padding:'6px 14px', borderRadius:5, cursor:'pointer', fontFamily:'monospace', fontWeight:700, fontSize:10, letterSpacing:1 }}>
          {isRunning ? '⟳ COMPILING...' : '▶ RUN'}
        </button>
      </div>

      <div style={{ display:'flex', flex:1, minHeight:0 }}>
        <FileTree files={files} activeFile={activeFile} onSelect={openFile} onNew={newFile} onDelete={deleteFile} onRename={renameFile}/>

        {/* ── EDITOR PANE ── */}
        <div style={{ width:'35%', display:'flex', flexDirection:'column', borderRight:'1px solid rgba(0,100,200,0.1)', minWidth:0 }}>
          {/* Editor tabs */}
          <div style={{ display:'flex', background:'rgba(0,5,16,0.95)', borderBottom:'1px solid rgba(0,100,200,0.09)', overflowX:'auto', flexShrink:0, minHeight:30 }}>
            {openTabs.map(tab => (
              <div key={tab} onClick={() => setActiveFile(tab)}
                style={{ display:'flex', alignItems:'center', gap:4, padding:'5px 9px', cursor:'pointer', whiteSpace:'nowrap', flexShrink:0,
                  borderBottom: activeFile===tab ? '2px solid #00aaff' : '2px solid transparent',
                  background:   activeFile===tab ? 'rgba(0,100,200,0.09)' : 'transparent',
                  color:        activeFile===tab ? '#00ccff' : '#446688', fontSize:10, fontFamily:'monospace' }}>
                <span style={{ opacity:0.4, fontSize:8 }}>{tab==='main.sat' ? '⚡' : '📄'}</span>
                <span>{tab.split('/').pop()}</span>
                <span onClick={e => closeTab(tab, e)} style={{ opacity:0.4, fontSize:9, cursor:'pointer', lineHeight:1 }}>✕</span>
              </div>
            ))}
          </div>

          {/* Import warning */}
          {activeFile !== 'main.sat' && !((files['main.sat']||'').includes(`"${activeFile}"`)) && (
            <div style={{ padding:'3px 10px', background:'rgba(80,60,0,0.1)', borderBottom:'1px solid rgba(150,120,0,0.12)', fontSize:8, color:'#886622', cursor:'pointer', display:'flex', justifyContent:'space-between' }}
              onClick={() => { updateFile('main.sat', `import "${activeFile}"\n` + (files['main.sat']||'')); openFile('main.sat'); }}>
              <span>Not imported in main.sat</span><span style={{ color:'#aa8822' }}>+ click to add import →</span>
            </div>
          )}

          {/* Breadcrumb */}
          <div style={{ padding:'3px 10px', background:'rgba(0,5,15,0.6)', borderBottom:'1px solid rgba(0,100,200,0.06)', fontSize:8, color:'#2a4055' }}>
            {activeFile.split('/').map((p, i, a) => (
              <span key={i}>{i > 0 && <span style={{ margin:'0 3px', opacity:0.3 }}>/</span>}<span style={{ color:i===a.length-1?'#446688':'#2a4055' }}>{p}</span></span>
            ))}
          </div>

          <SatEditor value={files[activeFile]||''} onChange={v => updateFile(activeFile, v)}/>

          {/* Message injector */}
          <div style={{ background:'rgba(0,5,18,0.97)', borderTop:'1px solid rgba(0,100,200,0.09)', padding:9, flexShrink:0 }}>
            <div style={{ fontSize:8, color:'#446688', letterSpacing:1.5, marginBottom:6, textTransform:'uppercase' }}>⚡ Inject Message → main.sat</div>
            <div style={{ display:'flex', gap:4, flexWrap:'wrap' }}>
              {[[msgSat,setMsgSat,'sat name',65],[msgEvent,setMsgEvent,'event',null],[msgTime,setMsgTime,'t(yr)',50],[msgData,setMsgData,'{"key":val}',null]].map(([val,setter,ph,w], i) => (
                <input key={i} value={val} onChange={e => setter(e.target.value)} placeholder={ph}
                  style={{ ...(w ? {width:w} : {flex: i===1?1:2, minWidth:i===1?70:100}), background:'rgba(0,12,35,0.8)', border:'1px solid rgba(0,100,200,0.22)', color:'#a8d8f8', padding:'4px 6px', borderRadius:4, fontFamily:'monospace', fontSize:10 }}/>
              ))}
              <button onClick={addMessage} style={{ background:'rgba(0,100,200,0.18)', border:'1px solid rgba(0,150,255,0.3)', color:'#66aaff', padding:'4px 8px', borderRadius:4, cursor:'pointer', fontFamily:'monospace', fontSize:10 }}>+ ADD</button>
            </div>
          </div>
        </div>

        {/* ── OUTPUT PANE ── */}
        <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden', minWidth:0 }}>
          {error && <div style={{ background:'rgba(160,0,0,0.1)', borderBottom:'1px solid rgba(255,0,0,0.18)', color:'#ff6666', padding:'6px 12px', fontSize:10, flexShrink:0 }}>⚠ {error}</div>}

          {!result ? (
            <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:10, color:'#152535' }}>
              <svg width="44" height="44" viewBox="0 0 60 60" opacity="0.18">
                <circle cx="30" cy="30" r="8" fill="#00e5ff"/>
                <ellipse cx="30" cy="30" rx="28" ry="10" fill="none" stroke="#00e5ff" strokeWidth="2"/>
                <ellipse cx="30" cy="30" rx="28" ry="10" fill="none" stroke="#00e5ff" strokeWidth="2" transform="rotate(60 30 30)"/>
              </svg>
              <div style={{ fontSize:10, letterSpacing:2 }}>PRESS ▶ RUN</div>
              <div style={{ fontSize:8, color:'#0d1e2d' }}>entry: main.sat</div>
            </div>
          ) : (
            <>
              {/* Tab bar */}
              <div style={{ display:'flex', background:'rgba(0,5,16,0.95)', borderBottom:'1px solid rgba(0,100,200,0.09)', flexShrink:0, alignItems:'center', overflowX:'auto' }}>
                {OUTPUT_TABS.map(tab => {
                  const badge      = tabBadge(tab);
                  const isCritical = tab === 'conjunctions' && result?.conjunctions?.some(c => c.risk === 'CRITICAL');
                  return (
                    <button key={tab} onClick={() => setActiveTab(tab)} style={{
                      background:   activeTab===tab ? 'rgba(0,150,255,0.09)' : 'transparent',
                      border:       'none',
                      borderBottom: activeTab===tab ? '2px solid #00aaff' : '2px solid transparent',
                      color:        activeTab===tab ? '#00ccff' : isCritical ? '#ff6644' : '#446688',
                      padding:'6px 10px', cursor:'pointer', fontFamily:'monospace', fontSize:8, letterSpacing:1.2, textTransform:'uppercase', whiteSpace:'nowrap'
                    }}>
                      {tab}
                      {badge && <span style={{ marginLeft:3, background:isCritical?'rgba(255,50,0,0.25)':'rgba(0,200,255,0.2)', color:isCritical?'#ff6644':'#00ccff', borderRadius:8, padding:'0 4px', fontSize:7 }}>{badge}</span>}
                    </button>
                  );
                })}
                <div style={{ flex:1 }}/>
                {/* Sat selector */}
                <div style={{ display:'flex', gap:4, padding:'0 8px' }}>
                  {result.satNames.map((n, i) => (
                    <button key={n} onClick={() => setActiveSat(i)} style={{
                      background:   activeSat===i ? `${SAT_COLORS[i%SAT_COLORS.length]}22` : 'transparent',
                      border:       `1px solid ${activeSat===i ? SAT_COLORS[i%SAT_COLORS.length]+'66' : 'rgba(0,100,200,0.15)'}`,
                      color:        activeSat===i ? SAT_COLORS[i%SAT_COLORS.length] : '#446688',
                      padding:'3px 8px', borderRadius:3, cursor:'pointer', fontFamily:'monospace', fontSize:9
                    }}>{n}</button>
                  ))}
                </div>
              </div>

              {/* ── Timeline / playback ── */}
              <div style={{ padding:'5px 10px', background:'rgba(0,4,12,0.5)', borderBottom:'1px solid rgba(0,100,200,0.06)', display:'flex', alignItems:'center', gap:6, flexShrink:0 }}>
                <button onClick={jumpStart}    style={btnBase} title="Start">⏮</button>
                <button onClick={stepBackward} style={btnBase} title="Step back">◀</button>
                <button onClick={togglePlay} title={playing?'Pause':'Play'}
                  style={{ ...btnBase, color:playing?'#00e5ff':'#00cc88', border:`1px solid ${playing?'rgba(0,200,255,0.35)':'rgba(0,200,100,0.35)'}`, minWidth:28, fontWeight:700 }}>
                  {playing ? '⏸' : '▶'}
                </button>
                <button onClick={stepForward}  style={btnBase} title="Step forward">▶</button>
                <button onClick={jumpEnd}      style={btnBase} title="End">⏭</button>
                <select value={playSpeed} onChange={e => setPlaySpeed(Number(e.target.value))}
                  style={{ background:'rgba(0,12,35,0.8)', border:'1px solid rgba(0,100,200,0.22)', color:'#446688', borderRadius:4, fontFamily:'monospace', fontSize:9, padding:'2px 4px', cursor:'pointer' }}>
                  {[0.25,0.5,1,2,4,8].map(s => <option key={s} value={s}>{s}×</option>)}
                </select>
                <input type="range" min="0" max="1" step="0.001" value={playhead}
                  onChange={e => { setPlaying(false); setPlayhead(parseFloat(e.target.value)); }}
                  style={{ flex:1, accentColor:'#00aaff' }}/>
                <span style={{ fontSize:9, color:'#00ccff', minWidth:90, textAlign:'right', fontFamily:'monospace' }}>
                  {frameData ? frameData.time.toFixed(3) : '0.000'}yr
                  <span style={{ color:'#335566', marginLeft:4 }}>#{currentFrame}</span>
                </span>
              </div>

              {/* ── Stat strip ── */}
              {frameData && (
                <div style={{ display:'flex', gap:4, padding:'6px 10px', flexWrap:'wrap', background:'rgba(0,3,10,0.4)', borderBottom:'1px solid rgba(0,100,200,0.06)', flexShrink:0, alignItems:'center' }}>
                  <div style={{ fontSize:9, color:SAT_COLORS[activeSat%SAT_COLORS.length], fontFamily:'monospace', alignSelf:'center', marginRight:4, fontWeight:700 }}>
                    {result.satNames[activeSat]}
                  </div>

                  {/* Eclipse / sunlight indicator */}
                  <div style={{
                    background: frameData.sunlit ? 'rgba(255,200,0,0.1)' : 'rgba(20,20,60,0.5)',
                    border:     `1px solid ${frameData.sunlit ? 'rgba(255,200,0,0.4)' : 'rgba(80,80,180,0.3)'}`,
                    borderRadius:6, padding:'4px 10px', display:'flex', alignItems:'center', gap:6, flexShrink:0
                  }}>
                    <span style={{ fontSize:14 }}>{frameData.sunlit ? '☀' : '🌑'}</span>
                    <div>
                      <div style={{ fontSize:7, color:frameData.sunlit?'#aa8800':'#446688', letterSpacing:1, textTransform:'uppercase' }}>
                        {frameData.sunlit ? 'SUNLIT' : 'ECLIPSE'}
                      </div>
                      <div style={{ fontSize:10, color:frameData.sunlit?'#ffcc44':'#8888cc', fontFamily:'monospace', fontWeight:700 }}>
                        ⚡ {(frameData.charge||0).toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  <StatCard label="ALT"  value={frameData.alt}  unit=" km"   color="#ffaa00"/>
                  <StatCard label="VX"   value={frameData.vx}   unit=" km/s" color="#00ff99"/>
                  <StatCard label="VY"   value={frameData.vy}   unit=" km/s" color="#00ff99"/>
                  <StatCard label="YAW"  value={frameData.yaw}  unit="°"     color="#aa66ff"/>
                  <StatCard label="FUEL" value={frameData.fuel} unit="%"     color="#ff6644"/>
                  <StatCard label="LAT"  value={frameData.lat}  unit="°"     color="#00ccff"/>
                  <StatCard label="LON"  value={frameData.lon}  unit="°"     color="#00ccff"/>

                  {/* Live GS contact indicators */}
                  {groundStations.length > 0 && gsResult && (() => {
                    const losNow = gsResult.losByFrame[currentFrame] || [];
                    return groundStations.map((gs, gi) => {
                      const entry = losNow.find(l => l.gsName===gs.name && l.satName===result.satNames[activeSat]);
                      if (!entry) return null;
                      const c = GS_COLORS[gi % GS_COLORS.length];
                      return (
                        <div key={gs.name} style={{ background:entry.inLOS?`${c}18`:'rgba(0,5,15,0.4)', border:`1px solid ${entry.inLOS?c+'55':'rgba(0,50,100,0.2)'}`, borderRadius:6, padding:'4px 8px', minWidth:72 }}>
                          <div style={{ fontSize:7, color:entry.inLOS?c+'aa':'#335566', letterSpacing:1, textTransform:'uppercase' }}>{gs.name}</div>
                          <div style={{ fontSize:10, color:entry.inLOS?c:'#1e3344', fontFamily:'monospace', fontWeight:700 }}>
                            {entry.inLOS ? `${entry.elevation.toFixed(0)}°` : 'NO LOS'}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}

              {/* ── Tab content ── */}
              <div style={{ flex:1, overflow:'auto', padding:12 }}>
                <OutputPanels
                  activeTab={activeTab} result={result} astView={astView}
                  activeSat={activeSat} setActiveSat={setActiveSat}
                  h={h} frameData={frameData} playhead={playhead}
                  groundStations={groundStations} gsResult={gsResult}
                  currentFrame={currentFrame}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// OutputPanels — renders the active tab content
// ─────────────────────────────────────────────────────────────────────────────
function OutputPanels({ activeTab, result, astView, activeSat, setActiveSat, h, frameData, playhead, groundStations, gsResult, currentFrame }) {
  const slicedHistories = result.histories.map(hist => hist.slice(0, Math.floor(playhead * hist.length) + 1));

  if (activeTab === 'orbit2d') return (
    <div style={{ display:'flex', gap:16, flexWrap:'wrap' }}>
      <div>
        <div style={{ fontSize:8, color:'#446688', marginBottom:5, letterSpacing:1.5, textTransform:'uppercase' }}>Orbital Track (XY Plane)</div>
        <OrbitCanvas2D histories={slicedHistories} satNames={result.satNames} playhead={playhead}/>
      </div>
      <div style={{ flex:1, minWidth:160 }}>
        <div style={{ fontSize:8, color:'#446688', marginBottom:8, letterSpacing:1.5, textTransform:'uppercase' }}>Attitude — {result.satNames[activeSat]}</div>
        {h && ['pitch','yaw','roll'].map((a, i) => (
          <MiniChart key={a} data={h.slice(0, Math.floor(playhead * h.length) + 1)} field={a} color={['#ff6644','#00ccff','#aa44ff'][i]} label={a} unit="°"/>
        ))}
        <div style={{ fontSize:8, color:'#446688', marginTop:12, marginBottom:6, letterSpacing:1.5, textTransform:'uppercase' }}>File Resolution</div>
        {astView?.resolvedFiles?.map((f, i) => (
          <div key={f} style={{ fontSize:9, color:f==='main.sat'?'#ffcc44':'#5577aa', padding:'2px 5px', borderLeft:`2px solid ${f==='main.sat'?'rgba(255,200,0,0.35)':'rgba(0,100,200,0.25)'}`, marginBottom:2, fontFamily:'monospace' }}>
            {i > 0 && <span style={{ marginRight:3, opacity:0.35, fontSize:8 }}>↳</span>}{f}
          </div>
        ))}
        <div style={{ fontSize:8, color:'#446688', marginTop:12, marginBottom:6, letterSpacing:1.5, textTransform:'uppercase' }}>Scheduled Events</div>
        {astView?.simConfig?.messages?.map((msg, i) => (
          <div key={i} style={{ padding:'2px 6px', marginBottom:2, borderRadius:3, fontSize:9, fontFamily:'monospace',
            background: msg.time <= (frameData?.time||0) ? 'rgba(0,200,100,0.07)' : 'rgba(0,40,80,0.1)',
            color:      msg.time <= (frameData?.time||0) ? '#00cc88' : '#446688',
            border:    `1px solid ${msg.time <= (frameData?.time||0) ? 'rgba(0,200,100,0.18)' : 'rgba(0,100,200,0.1)'}` }}>
            {msg.time <= (frameData?.time||0) ? '✓' : '○'} T={msg.time}y [{msg.sat}] "{msg.event}"
          </div>
        ))}
      </div>
    </div>
  );

  if (activeTab === 'orbit3d') return (
    <div>
      <div style={{ fontSize:8, color:'#446688', marginBottom:6, letterSpacing:1.5, textTransform:'uppercase' }}>3D Orbital View — drag to rotate · scroll to zoom</div>
      <OrbitCanvas3D histories={slicedHistories} satNames={result.satNames} playhead={playhead} groundStations={groundStations} losByFrame={gsResult?.losByFrame} maneuverPlans={result.maneuverPlans||[]} satellites={result.satellites||[]}/>
      <div style={{ display:'flex', gap:8, marginTop:10, flexWrap:'wrap' }}>
        {result.satNames.map((n, i) => (
          <div key={n} style={{ display:'flex', alignItems:'center', gap:5, fontSize:9, fontFamily:'monospace', color:SAT_COLORS[i%SAT_COLORS.length] }}>
            <div style={{ width:10, height:3, background:SAT_COLORS[i%SAT_COLORS.length], borderRadius:2 }}/>
            {n} · alt={result.histories[i]?.[result.histories[i].length-1]?.alt.toFixed(0)||'?'} km
          </div>
        ))}
      </div>
    </div>
  );

  if (activeTab === 'ground') return (
    <div>
      <div style={{ fontSize:8, color:'#446688', marginBottom:6, letterSpacing:1.5, textTransform:'uppercase' }}>Ground Track — Earth-fixed projection</div>
      <GroundTrack histories={slicedHistories} satNames={result.satNames} playhead={playhead} groundStations={groundStations} losByFrame={gsResult?.losByFrame} satellites={result.satellites||[]}/>
      <div style={{ marginTop:10, display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
        {result.satNames.map((n, i) => {
          const ld = result.histories[i]?.[Math.floor(playhead * (result.histories[i].length-1))];
          return ld ? (
            <div key={n} style={{ background:'rgba(0,8,20,0.5)', borderRadius:5, padding:'7px 10px', border:`1px solid ${SAT_COLORS[i%SAT_COLORS.length]}22` }}>
              <div style={{ fontSize:9, color:SAT_COLORS[i%SAT_COLORS.length], fontWeight:700, marginBottom:4 }}>{n}</div>
              <div style={{ fontSize:9, color:'#5577aa', fontFamily:'monospace' }}>LAT: {ld.lat.toFixed(2)}° · LON: {ld.lon.toFixed(2)}°</div>
              <div style={{ fontSize:9, color:'#5577aa', fontFamily:'monospace' }}>ALT: {ld.alt.toFixed(1)} km · {ld.sunlit ? '☀ SUNLIT' : '🌑 ECLIPSE'}</div>
            </div>
          ) : null;
        })}
      </div>
    </div>
  );

  if (activeTab === 'contacts') return (
    <ContactsPanel
      contacts={gsResult?.contacts||[]} gsMessages={gsResult?.gsMessages||[]}
      groundStations={groundStations} satNames={result.satNames}
      playhead={playhead} result={result}/>
  );

  if (activeTab === 'maneuvers') return (
    <ManeuversPanel maneuverPlans={result.maneuverPlans||[]} satNames={result.satNames} astView={astView}/>
  );

  if (activeTab === 'conjunctions') return (
    <ConjunctionsPanel
      conjunctions={result.conjunctions||[]} satNames={result.satNames}
      playhead={playhead} result={result}/>
  );

  if (activeTab === 'charts' && h) return (
    <div>
      <div style={{ display:'flex', gap:6, marginBottom:10, flexWrap:'wrap' }}>
        {result.satNames.map((n, i) => (
          <button key={n} onClick={() => setActiveSat(i)} style={{
            background: activeSat===i ? `${SAT_COLORS[i%SAT_COLORS.length]}22` : 'transparent',
            border: `1px solid ${SAT_COLORS[i%SAT_COLORS.length]}44`,
            color: SAT_COLORS[i%SAT_COLORS.length], padding:'3px 8px', borderRadius:3, cursor:'pointer', fontFamily:'monospace', fontSize:9
          }}>{n}</button>
        ))}
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:9 }}>
        {[
          { f:'alt',          l:'Altitude',             c:'#ffaa00', u:'km'  },
          { f:'vx',           l:'Velocity X',           c:'#00ff99', u:'km/s'},
          { f:'vy',           l:'Velocity Y',           c:'#44ffaa', u:'km/s'},
          { f:'yaw',          l:'Yaw',                  c:'#aa44ff', u:'°'   },
          { f:'fuel',         l:'Fuel',                 c:'#ff6644', u:'%'   },
          { f:'charge',       l:'Battery Charge',       c:'#ffcc44', u:'%'   },
          { f:'sunlit',       l:'Sunlit (1=sun 0=eclip)',c:'#ffe066', u:''   },
          { f:'temperature',  l:'Temperature',          c:'#ff4488', u:'°C'  },
          { f:'lat',          l:'Latitude',             c:'#00ccff', u:'°'   },
          { f:'r',            l:'Orbital Radius',       c:'#ffcc44', u:'km'  },
        ].map(({ f, l, c, u }) => (
          <div key={f} style={{ background:'rgba(0,5,18,0.5)', borderRadius:6, padding:9, border:'1px solid rgba(0,100,200,0.07)' }}>
            <MiniChart data={h.slice(0, Math.floor(playhead * h.length) + 1)} field={f} color={c} label={l} unit={u}/>
          </div>
        ))}
      </div>
    </div>
  );

  if (activeTab === 'telemetry' && frameData) return (
    <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(155px,1fr))', gap:8 }}>
      {Object.entries(frameData).map(([k, v]) => {
        const isEclipseField = k === 'sunlit' || k === 'charge';
        const fieldColor = k==='sunlit' ? (v?'#ffcc44':'#8888cc') : k==='charge' ? '#ffcc44' : '#00e5ff';
        const fieldBorder = k==='sunlit' ? (v?'rgba(255,200,0,0.2)':'rgba(80,80,180,0.2)') : 'rgba(0,100,200,0.09)';
        return (
          <div key={k} style={{ background:'rgba(0,8,24,0.7)', borderRadius:5, padding:10, border:`1px solid ${fieldBorder}` }}>
            <div style={{ fontSize:8, color:'#446688', letterSpacing:1, textTransform:'uppercase', marginBottom:2, display:'flex', alignItems:'center', gap:4 }}>
              {k==='sunlit' && <span>{v ? '☀' : '🌑'}</span>}
              {k==='charge' && <span>⚡</span>}
              {k}
            </div>
            <div style={{ fontSize:14, color:fieldColor, fontWeight:700 }}>
              {k === 'sunlit'
                ? (v ? 'SUNLIT' : 'ECLIPSE')
                : typeof v === 'number' ? v.toFixed(4) : v}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (activeTab === 'logs') return (
    <div style={{ background:'rgba(0,3,12,0.8)', borderRadius:6, padding:12, border:'1px solid rgba(0,100,200,0.07)' }}>
      <div style={{ fontSize:8, color:'#446688', marginBottom:8, letterSpacing:1.5 }}>RUNTIME LOGS — {result.logs.length} entries</div>
      {result.logs.length === 0
        ? <div style={{ color:'#1e3344', fontSize:11 }}>No events logged.</div>
        : result.logs.map((log, i) => {
          const isErr     = log.includes('ERR');
          const isWarn    = log.includes('WARN');
          const isGS      = log.includes('[GS:');
          const isEclipse = log.includes('ECLIPSE') || log.includes('SUNLIGHT') || log.includes('☀') || log.includes('🌑');
          const isConj    = log.includes('CONJUNCTION');
          const isLowPow  = log.includes('LOW POWER');
          const color     = isErr?'#ff6666':isWarn?'#ffaa44':isConj?'#ff8844':isLowPow?'#ffcc44':isEclipse?'#eecc55':isGS?'#ffcc44':'#88ddaa';
          return <div key={i} style={{ fontSize:10, color, marginBottom:2, lineHeight:1.6, fontFamily:'monospace' }}>{log}</div>;
        })
      }
    </div>
  );

  if (activeTab === 'ast' && astView) return (
    <div>
      <div style={{ fontSize:8, color:'#446688', marginBottom:8, letterSpacing:1.5 }}>
        COMPILED AST · {astView.resolvedFiles?.length} files · {astView.satellites?.length} sats · {Object.keys(astView.modules).length} modules
        {groundStations.length > 0 && <span style={{ color:'#ffcc44', marginLeft:8 }}>· {groundStations.length} GS</span>}
        {astView.maneuvers?.length > 0 && <span style={{ color:'#44ccff', marginLeft:8 }}>· {astView.maneuvers.length} maneuvers</span>}
      </div>

      {/* Satellites */}
      <div style={{ marginBottom:10, background:'rgba(0,8,20,0.5)', borderRadius:6, border:'1px solid rgba(255,200,0,0.12)', overflow:'hidden' }}>
        <div style={{ padding:'5px 10px', background:'rgba(255,200,0,0.06)', color:'#ffcc44', fontSize:9, fontWeight:700 }}>SATELLITES</div>
        {astView.satellites?.map(s => (
          <div key={s.name} style={{ padding:'4px 10px', borderTop:'1px solid rgba(100,80,0,0.1)', fontSize:10, fontFamily:'monospace', color:'#aa8833' }}>
            {s.name} · alt={s.altitude}km · inc={s.inclination}° · RAAN={s.raan}°
          </div>
        ))}
      </div>

      {/* Maneuvers */}
      {astView.maneuvers?.length > 0 && (
        <div style={{ marginBottom:10, background:'rgba(0,8,20,0.5)', borderRadius:6, border:'1px solid rgba(0,200,255,0.12)', overflow:'hidden' }}>
          <div style={{ padding:'5px 10px', background:'rgba(0,200,255,0.06)', color:'#44ccff', fontSize:9, fontWeight:700 }}>MANEUVERS</div>
          {astView.maneuvers.map((m, i) => (
            <div key={i} style={{ padding:'4px 10px', borderTop:'1px solid rgba(0,100,130,0.1)', fontSize:10, fontFamily:'monospace', color:'#3399aa' }}>
              {m.sat} · {m.fromAlt??'current'}→{m.toAlt}km · inc:{m.fromInc??'current'}→{m.toInc??'unchanged'}° {m.note && `· "${m.note}"`}
            </div>
          ))}
        </div>
      )}

      {/* Objects */}
      {Object.entries(astView.objects).map(([name, obj]) => (
        <div key={name} style={{ marginBottom:8, background:'rgba(0,8,20,0.5)', borderRadius:6, border:'1px solid rgba(0,200,100,0.12)', overflow:'hidden' }}>
          <div style={{ padding:'5px 10px', background:'rgba(0,200,100,0.06)', color:'#00cc88', fontSize:9, fontWeight:700 }}>OBJECT: {name}</div>
          {Object.entries(obj.methods).map(([m, body]) => (
            <div key={m} style={{ padding:'4px 10px', borderTop:'1px solid rgba(0,100,50,0.1)' }}>
              <div style={{ fontSize:8, color:'#669977', marginBottom:2 }}>⟶ {m}</div>
              <pre style={{ fontSize:9, color:'#445a4a', margin:0, whiteSpace:'pre-wrap' }}>{body.trim()}</pre>
            </div>
          ))}
        </div>
      ))}

      {/* Modules */}
      {Object.entries(astView.modules).map(([name, mod]) => (
        <div key={name} style={{ marginBottom:8, background:'rgba(0,8,20,0.5)', borderRadius:6, border:'1px solid rgba(0,100,200,0.12)', overflow:'hidden' }}>
          <div style={{ padding:'5px 10px', background:'rgba(0,100,200,0.06)', color:'#00aaff', fontSize:9, fontWeight:700 }}>MODULE: {name}</div>
          {Object.entries(mod.methods).map(([m, body]) => (
            <div key={m} style={{ padding:'4px 10px', borderTop:'1px solid rgba(0,50,100,0.1)' }}>
              <div style={{ fontSize:8, color:'#5577aa', marginBottom:2 }}>⟶ {m}()</div>
              <pre style={{ fontSize:9, color:'#3a4f66', margin:0, whiteSpace:'pre-wrap' }}>{body.trim()}</pre>
            </div>
          ))}
        </div>
      ))}

      {/* Sim config */}
      <div style={{ background:'rgba(0,8,20,0.5)', borderRadius:6, border:'1px solid rgba(100,0,200,0.12)', padding:10 }}>
        <div style={{ color:'#aa66ff', fontSize:9, fontWeight:700, marginBottom:4 }}>SIM CONFIG</div>
        <pre style={{ fontSize:10, color:'#5a4477', margin:0 }}>{JSON.stringify(astView.simConfig, null, 2)}</pre>
      </div>
    </div>
  );

  return null;
}