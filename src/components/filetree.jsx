import { useState } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// FileTree — VS Code-style file explorer sidebar
// ─────────────────────────────────────────────────────────────────────────────

export default function FileTree({ files, activeFile, onSelect, onNew, onDelete, onRename }) {
  const [newName,   setNewName]  = useState('');
  const [showNew,   setShowNew]  = useState(false);
  const [renaming,  setRenaming] = useState(null);
  const [renameVal, setRenameVal]= useState('');

  const safeFiles = files || {};

  function buildTree(paths) {
    const t = {};
    paths.forEach(p => {
      const parts = p.split('/');
      let n = t;
      parts.forEach((part, i) => {
        if (i === parts.length-1) n[part] = { __file__: p };
        else { n[part] = n[part] || {}; n = n[part]; }
      });
    });
    return t;
  }

  function renderNode(node, prefix, depth) {
    return Object.entries(node)
      .sort(([a, av], [b, bv]) => {
        const af = !!av.__file__, bf = !!bv.__file__;
        if (af !== bf) return af ? 1 : -1;
        return a.localeCompare(b);
      })
      .map(([key, val]) => {
        if (key === '__file__') return null;
        const fp = prefix ? `${prefix}/${key}` : key;

        if (val.__file__) {
          const isA = activeFile === val.__file__;
          const isE = val.__file__ === 'main.sat';
          return (
            <div key={fp} onClick={() => onSelect(val.__file__)}
              style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 6px',
                paddingLeft: 10+depth*13, cursor:'pointer', borderRadius:3, margin:'1px 3px',
                background: isA ? 'rgba(0,150,255,0.16)' : 'transparent',
                color: isA ? '#00ccff' : isE ? '#ffcc44' : '#7799bb',
                fontSize:11, fontFamily:'monospace', transition:'background 0.1s' }}
              onMouseEnter={e=>{ if(!isA) e.currentTarget.style.background='rgba(0,100,200,0.08)'; }}
              onMouseLeave={e=>{ if(!isA) e.currentTarget.style.background='transparent'; }}>
              {renaming === val.__file__
                ? <input autoFocus value={renameVal} onChange={e=>setRenameVal(e.target.value)}
                    onClick={e=>e.stopPropagation()}
                    onKeyDown={e=>{
                      if(e.key==='Enter'){ onRename(val.__file__,renameVal); setRenaming(null); }
                      if(e.key==='Escape') setRenaming(null);
                    }}
                    style={{ flex:1, background:'rgba(0,20,50,0.9)', border:'1px solid #00aaff',
                      color:'#a8d8f8', padding:'1px 5px', borderRadius:3, fontFamily:'monospace', fontSize:10 }}/>
                : <>
                    <span style={{ opacity:0.5, fontSize:9 }}>{isE ? '⚡' : '📄'}</span>
                    <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{key}</span>
                    {!isE && (
                      <span style={{ display:'flex', gap:1 }} onClick={e=>e.stopPropagation()}>
                        <button onClick={()=>{ setRenaming(val.__file__); setRenameVal(key); }}
                          style={{ background:'none', border:'none', color:'#446688', cursor:'pointer', fontSize:9, padding:'0 2px' }}>✏</button>
                        <button onClick={()=>{ if(window.confirm(`Delete ${val.__file__}?`)) onDelete(val.__file__); }}
                          style={{ background:'none', border:'none', color:'#884444', cursor:'pointer', fontSize:9, padding:'0 2px' }}>✕</button>
                      </span>
                    )}
                  </>}
            </div>
          );
        }

        return (
          <div key={fp}>
            <div style={{ padding:'4px 6px 2px', paddingLeft:7+depth*13, fontSize:9, color:'#335566',
              fontFamily:'monospace', display:'flex', alignItems:'center', gap:4 }}>
              <span style={{opacity:0.5}}>📁</span>
              <span style={{textTransform:'uppercase',letterSpacing:1}}>{key}</span>
            </div>
            {renderNode(val, fp, depth+1)}
          </div>
        );
      });
  }

  return (
    <div style={{ background:'rgba(0,5,16,0.97)', borderRight:'1px solid rgba(0,100,200,0.12)',
      width:185, display:'flex', flexDirection:'column', userSelect:'none', flexShrink:0 }}>
      {/* Header */}
      <div style={{ padding:'7px 10px', borderBottom:'1px solid rgba(0,100,200,0.1)',
        display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <span style={{ fontSize:9, color:'#335566', letterSpacing:1.5, textTransform:'uppercase' }}>Explorer</span>
        <button onClick={()=>setShowNew(v=>!v)}
          style={{ background:'rgba(0,100,200,0.15)', border:'1px solid rgba(0,150,255,0.2)',
            color:'#5588cc', width:18, height:18, borderRadius:3, cursor:'pointer',
            fontSize:13, lineHeight:1, padding:0, display:'flex', alignItems:'center', justifyContent:'center' }}>+</button>
      </div>

      {/* New file input */}
      {showNew && (
        <div style={{ padding:'6px 8px', borderBottom:'1px solid rgba(0,100,200,0.1)', background:'rgba(0,12,30,0.8)' }}>
          <input autoFocus placeholder="path/file.sat" value={newName} onChange={e=>setNewName(e.target.value)}
            onKeyDown={e=>{
              if(e.key==='Enter' && newName.trim()){ onNew(newName.trim()); setNewName(''); setShowNew(false); }
              if(e.key==='Escape') setShowNew(false);
            }}
            style={{ width:'100%', boxSizing:'border-box', background:'rgba(0,15,40,0.8)',
              border:'1px solid rgba(0,100,200,0.35)', color:'#a8d8f8', padding:'4px 7px',
              borderRadius:4, fontFamily:'monospace', fontSize:10 }}/>
          <div style={{ fontSize:8, color:'#335566', marginTop:2 }}>Enter to create</div>
        </div>
      )}

      <div style={{ flex:1, overflow:'auto', paddingTop:3, paddingBottom:6 }}>
        {renderNode(buildTree(Object.keys(safeFiles)), '', 0)}
      </div>

      <div style={{ padding:'5px 10px', borderTop:'1px solid rgba(0,100,200,0.07)', fontSize:8, color:'#1e3344' }}>
        {Object.keys(safeFiles).length} files in workspace
      </div>
    </div>
  );
}