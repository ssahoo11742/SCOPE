import { useRef, useMemo, useState, useEffect, useCallback } from "react";
import { highlight } from '../utils/highlight.js';

// ─────────────────────────────────────────────────────────────────────────────
// SatEditor
//
// Features:
//   • Syntax highlighting (overlay pre + transparent textarea)
//   • Tab → 2-space indent, Shift+Tab → dedent, auto-indent on Enter
//   • Ctrl+Z / Ctrl+Y  — custom undo/redo stack (not the browser's)
//   • Ctrl+F           — open Find bar
//   • Ctrl+H           — open Find & Replace bar
//   • Ctrl+D           — add cursor at next occurrence of selected word
//   • Ctrl+/           — toggle line comment
//   • Multi-cursor typing: all cursors receive the same keystrokes
// ─────────────────────────────────────────────────────────────────────────────

const FONT   = "'JetBrains Mono','Fira Code',monospace";
const FSIZE  = 12;
const LHEIGHT = 1.75;
const PAD    = 14;

const BASE_STYLE = {
  position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  padding: PAD, boxSizing: 'border-box',
  fontFamily: FONT, fontSize: FSIZE, lineHeight: LHEIGHT,
  whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0,
};

// ── Undo stack entry ──
function makeEntry(value, selStart, selEnd) {
  return { value, selStart, selEnd };
}

// ── Find all match ranges for a query in text ──
function findAll(text, query, caseSensitive, wholeWord) {
  if (!query) return [];
  const flags = caseSensitive ? 'g' : 'gi';
  let pat = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (wholeWord) pat = `\\b${pat}\\b`;
  const re = new RegExp(pat, flags);
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}

// ── Build highlight HTML with find-match overlays ──
function buildHighlightHtml(code, matches, cursors, currentMatch) {
  // We'll inject <mark> spans by rebuilding through the token HTML
  // Strategy: highlight normally, then overlay marks via absolute positioned divs
  // (simpler: just return the syntax-highlighted HTML; marks are separate canvas layer)
  return highlight(code);
}

export default function SatEditor({ value, onChange }) {
  const taRef    = useRef(null);
  const hiRef    = useRef(null);
  const markRef  = useRef(null); // canvas for match highlights + multi-cursor lines
  const wrapRef  = useRef(null);

  // ── Undo / Redo stacks ──
  const undoStack = useRef([makeEntry('', 0, 0)]);
  const undoIdx   = useRef(0);
  const skipPush  = useRef(false);

  // ── Find / Replace state ──
  const [findOpen,      setFindOpen]      = useState(false);
  const [replaceOpen,   setReplaceOpen]   = useState(false);
  const [query,         setQuery]         = useState('');
  const [replaceVal,    setReplaceVal]    = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord,     setWholeWord]     = useState(false);
  const [matchIdx,      setMatchIdx]      = useState(0);
  const findInputRef    = useRef(null);

  // ── Multi-cursor: list of { start, end } selection ranges ──
  const [cursors, setCursors] = useState([]); // extra cursors beyond the textarea's native one

  // ── Sync scroll between textarea and highlight pre ──
  function syncScroll() {
    if (hiRef.current && taRef.current) {
      hiRef.current.scrollTop  = taRef.current.scrollTop;
      hiRef.current.scrollLeft = taRef.current.scrollLeft;
    }
    drawOverlay();
  }

  // ── Push to undo stack ──
  const pushUndo = useCallback((val, ss, se) => {
    if (skipPush.current) { skipPush.current = false; return; }
    const stack = undoStack.current;
    // Trim forward history
    undoStack.current = stack.slice(0, undoIdx.current + 1);
    undoStack.current.push(makeEntry(val, ss, se));
    // Cap at 200
    if (undoStack.current.length > 200) undoStack.current.shift();
    undoIdx.current = undoStack.current.length - 1;
  }, []);

  const applyUndo = useCallback((delta) => {
    const newIdx = undoIdx.current + delta;
    if (newIdx < 0 || newIdx >= undoStack.current.length) return;
    undoIdx.current = newIdx;
    const entry = undoStack.current[newIdx];
    skipPush.current = true;
    onChange(entry.value);
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.selectionStart = entry.selStart;
        taRef.current.selectionEnd   = entry.selEnd;
        taRef.current.focus();
      }
    });
  }, [onChange]);

  // ── Compute matches ──
  const matches = useMemo(() => findAll(value, query, caseSensitive, wholeWord), [value, query, caseSensitive, wholeWord]);

  // ── Draw overlay canvas (find highlights + multi-cursors) ──
  const drawOverlay = useCallback(() => {
    const canvas = markRef.current;
    const ta     = taRef.current;
    if (!canvas || !ta) return;
    const ctx = canvas.getContext('2d');
    canvas.width  = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!matches.length && !cursors.length) return;

    // Measure character size using a hidden span
    ctx.font = `${FSIZE}px ${FONT}`;
    const charW = ctx.measureText('M').width;
    const lineH = FSIZE * LHEIGHT;
    const scrollTop = ta.scrollTop;

    // Helper: offset → {col, row}
    function offsetToRC(offset) {
      const lines = value.slice(0, offset).split('\n');
      return { row: lines.length - 1, col: lines[lines.length - 1].length };
    }

    function rcToXY(row, col) {
      // wrap-aware would be complex; approximate for non-wrapped view
      return { x: PAD + col * charW, y: PAD + row * lineH - scrollTop };
    }

    // Draw find match highlights
    matches.forEach((m, i) => {
      const { row: r0, col: c0 } = offsetToRC(m.start);
      const { row: r1, col: c1 } = offsetToRC(m.end);
      const { x, y } = rcToXY(r0, c0);
      const w = (i === matchIdx % (matches.length || 1))
        ? charW * (m.end - m.start)
        : charW * (m.end - m.start);
      const isActive = i === matchIdx % Math.max(matches.length, 1);
      ctx.fillStyle = isActive ? 'rgba(255,200,50,0.35)' : 'rgba(100,160,255,0.2)';
      ctx.fillRect(x, y, w, lineH);
      if (isActive) {
        ctx.strokeStyle = 'rgba(255,200,50,0.8)';
        ctx.lineWidth   = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, lineH - 1);
      }
    });

    // Draw extra multi-cursors (vertical bars)
    cursors.forEach(cur => {
      const { row, col } = offsetToRC(cur.start);
      const { x, y }     = rcToXY(row, col);
      ctx.fillStyle = 'rgba(0,229,255,0.9)';
      ctx.fillRect(x, y + 2, 1.5, lineH - 4);
    });
  }, [value, matches, matchIdx, cursors]);

  useEffect(() => { drawOverlay(); }, [drawOverlay]);

  // Resize observer to redraw on layout change
  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver(() => drawOverlay());
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [drawOverlay]);

  // Focus find input when opened
  useEffect(() => {
    if ((findOpen || replaceOpen) && findInputRef.current) {
      findInputRef.current.focus();
      // Pre-fill with selection
      if (taRef.current) {
        const sel = taRef.current.value.slice(taRef.current.selectionStart, taRef.current.selectionEnd);
        if (sel && sel.length < 100) setQuery(sel);
      }
    }
  }, [findOpen, replaceOpen]);

  // ── Navigate matches ──
  const gotoMatch = useCallback((idx) => {
    if (!matches.length) return;
    const i = ((idx % matches.length) + matches.length) % matches.length;
    setMatchIdx(i);
    const m = matches[i];
    if (taRef.current) {
      taRef.current.focus();
      taRef.current.selectionStart = m.start;
      taRef.current.selectionEnd   = m.end;
      // Scroll into view
      const lineH   = FSIZE * LHEIGHT;
      const lines   = value.slice(0, m.start).split('\n');
      const lineNum = lines.length - 1;
      taRef.current.scrollTop = lineNum * lineH - taRef.current.offsetHeight / 2;
    }
    requestAnimationFrame(drawOverlay);
  }, [matches, value, drawOverlay]);

  // ── Replace ──
  const replaceOne = useCallback(() => {
    if (!matches.length) return;
    const i = matchIdx % matches.length;
    const m = matches[i];
    const newVal = value.slice(0, m.start) + replaceVal + value.slice(m.end);
    pushUndo(value, m.start, m.end);
    onChange(newVal);
    setTimeout(() => gotoMatch(i), 10);
  }, [matches, matchIdx, value, replaceVal, onChange, pushUndo, gotoMatch]);

  const replaceAll = useCallback(() => {
    if (!matches.length) return;
    let offset = 0, newVal = value;
    const sorted = [...matches].sort((a, b) => a.start - b.start);
    for (const m of sorted) {
      const s = m.start + offset, e = m.end + offset;
      newVal = newVal.slice(0, s) + replaceVal + newVal.slice(e);
      offset += replaceVal.length - (m.end - m.start);
    }
    pushUndo(value, 0, 0);
    onChange(newVal);
  }, [matches, value, replaceVal, onChange, pushUndo]);

  // ── Ctrl+D: add cursor at next match of current word ──
  const addNextCursor = useCallback(() => {
    const ta  = taRef.current;
    if (!ta) return;
    const ss  = ta.selectionStart, se = ta.selectionEnd;
    const word = value.slice(ss, se) || (() => {
      // expand to word under cursor
      let l = ss, r = ss;
      while (l > 0 && /\w/.test(value[l-1])) l--;
      while (r < value.length && /\w/.test(value[r])) r++;
      ta.selectionStart = l; ta.selectionEnd = r;
      return value.slice(l, r);
    })();
    if (!word) return;
    const searchFrom = cursors.length
      ? cursors[cursors.length - 1].end
      : se;
    const idx = value.indexOf(word, searchFrom);
    if (idx === -1 || idx === ss) return; // wrapped or same
    setCursors(prev => [...prev, { start: idx, end: idx + word.length }]);
    requestAnimationFrame(drawOverlay);
  }, [value, cursors, drawOverlay]);

  // ── Apply multi-cursor edit (insert/delete at all cursor positions) ──
  const applyMultiCursor = useCallback((insert, deleteCount = 0) => {
    if (!cursors.length) return false;
    const ta  = taRef.current;
    const ss  = ta.selectionStart;
    // Combine primary + extra cursors, sort descending so offsets stay valid
    const all = [{ start: ss, end: ta.selectionEnd }, ...cursors]
      .sort((a, b) => b.start - a.start);
    let newVal = value;
    for (const cur of all) {
      const from = cur.start - deleteCount;
      const to   = cur.end;
      newVal = newVal.slice(0, Math.max(0, from)) + insert + newVal.slice(to);
    }
    pushUndo(value, ss, ta.selectionEnd);
    onChange(newVal);
    // Reposition primary cursor
    const shift = all.filter(c => c.start < ss).length * (insert.length - deleteCount);
    requestAnimationFrame(() => {
      if (ta) {
        ta.selectionStart = ta.selectionEnd = ss + insert.length - deleteCount + shift;
      }
    });
    // Clear cursors after edit
    setCursors([]);
    return true;
  }, [cursors, value, onChange, pushUndo]);

  // ── Main keydown handler ──
  function handleKeyDown(e) {
    const ta   = taRef.current;
    const ss   = ta.selectionStart;
    const se   = ta.selectionEnd;
    const ctrl = e.ctrlKey || e.metaKey;

    // ── Ctrl+Z / Ctrl+Y ──
    if (ctrl && e.key === 'z' && !e.shiftKey) { e.preventDefault(); applyUndo(-1); return; }
    if (ctrl && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); applyUndo(+1); return; }

    // ── Ctrl+F / Ctrl+H ──
    if (ctrl && e.key === 'f') { e.preventDefault(); setFindOpen(true); setReplaceOpen(false); return; }
    if (ctrl && e.key === 'h') { e.preventDefault(); setFindOpen(true); setReplaceOpen(true); return; }

    // ── Ctrl+D: add next cursor ──
    if (ctrl && e.key === 'd') { e.preventDefault(); addNextCursor(); return; }

    // ── Escape: close find bar / clear cursors ──
    if (e.key === 'Escape') {
      if (findOpen || replaceOpen) { setFindOpen(false); setReplaceOpen(false); ta.focus(); return; }
      if (cursors.length) { setCursors([]); return; }
    }

    // ── Ctrl+/ : toggle comment ──
    if (ctrl && e.key === '/') {
      e.preventDefault();
      const lines  = value.split('\n');
      let offset   = 0, startLine = -1, endLine = -1;
      for (let i = 0; i < lines.length; i++) {
        const len = lines[i].length + 1;
        if (offset + len > ss && startLine === -1) startLine = i;
        if (offset + len > se && endLine === -1)   endLine = i;
        offset += len;
      }
      if (endLine === -1) endLine = lines.length - 1;
      const allCommented = lines.slice(startLine, endLine + 1).every(l => l.trimStart().startsWith('#'));
      for (let i = startLine; i <= endLine; i++) {
        lines[i] = allCommented ? lines[i].replace(/^(\s*)#\s?/, '$1') : lines[i].replace(/^(\s*)/, '$1# ');
      }
      const newVal = lines.join('\n');
      pushUndo(value, ss, se);
      onChange(newVal);
      return;
    }

    // ── Multi-cursor typing passthrough ──
    if (cursors.length) {
      if (e.key.length === 1 && !ctrl) {
        e.preventDefault();
        applyMultiCursor(e.key, se - ss);
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        applyMultiCursor('', ss === se ? 1 : 0);
        return;
      }
    }

    // ── Tab / Shift+Tab ──
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        // Dedent selected lines
        const lines   = value.split('\n');
        let offset    = 0, sl = -1, el = -1;
        for (let i = 0; i < lines.length; i++) {
          const len = lines[i].length + 1;
          if (offset + len > ss && sl === -1) sl = i;
          if (offset + len > se && el === -1) el = i;
          offset += len;
        }
        if (el === -1) el = lines.length - 1;
        for (let i = sl; i <= el; i++) {
          lines[i] = lines[i].replace(/^ {1,2}/, '');
        }
        const newVal = lines.join('\n');
        pushUndo(value, ss, se);
        onChange(newVal);
      } else if (ss !== se) {
        // Indent block
        const lines   = value.split('\n');
        let offset    = 0, sl = -1, el = -1;
        for (let i = 0; i < lines.length; i++) {
          const len = lines[i].length + 1;
          if (offset + len > ss && sl === -1) sl = i;
          if (offset + len > se && el === -1) el = i;
          offset += len;
        }
        if (el === -1) el = lines.length - 1;
        for (let i = sl; i <= el; i++) lines[i] = '  ' + lines[i];
        const newVal = lines.join('\n');
        pushUndo(value, ss, se);
        onChange(newVal);
      } else {
        // Single tab insert
        const newVal = value.slice(0, ss) + '  ' + value.slice(se);
        pushUndo(value, ss, se);
        onChange(newVal);
        requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = ss + 2; });
      }
      return;
    }

    // ── Enter: auto-indent ──
    if (e.key === 'Enter') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', ss - 1) + 1;
      const curLine   = value.slice(lineStart, ss);
      const indentMatch = curLine.match(/^(\s*)/);
      const indent    = indentMatch ? indentMatch[1] : '';
      const prevTrimmed = curLine.trimEnd();
      // Add extra indent after block-opening tokens
      const extraIndent = prevTrimmed.endsWith(':') ? '  ' : '';
      const insert    = '\n' + indent + extraIndent;
      const newVal    = value.slice(0, ss) + insert + value.slice(se);
      pushUndo(value, ss, se);
      onChange(newVal);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = ss + insert.length;
      });
      return;
    }

    // ── Regular edits: push to undo stack on word boundary or pause ──
    // We batch by pushing on space/punctuation rather than every keypress
    if (!ctrl && e.key.length === 1) {
      const isBoundary = /[\s,;:()\[\]{}]/.test(e.key);
      if (isBoundary || !undoStack.current.length) {
        pushUndo(value, ss, se);
      }
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      pushUndo(value, ss, se);
    }
  }

  const hiHtml = useMemo(() => highlight(value), [value]);

  // ── Find bar keyboard ──
  function handleFindKey(e) {
    if (e.key === 'Enter')  { e.preventDefault(); gotoMatch(matchIdx + (e.shiftKey ? -1 : 1)); }
    if (e.key === 'Escape') { setFindOpen(false); setReplaceOpen(false); taRef.current?.focus(); }
  }

  const matchLabel = matches.length
    ? `${(matchIdx % matches.length) + 1} / ${matches.length}`
    : query ? '0 results' : '';

  // Pill style for find buttons
  const pillBtn = (active) => ({
    background: active ? 'rgba(0,150,255,0.3)' : 'rgba(0,50,100,0.3)',
    border: `1px solid ${active ? 'rgba(0,200,255,0.5)' : 'rgba(0,100,200,0.2)'}`,
    color: active ? '#00e5ff' : '#446688',
    borderRadius: 3, padding:'1px 6px', cursor:'pointer', fontSize:9,
    fontFamily:'monospace', lineHeight:'18px',
  });

  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden', position:'relative' }}>

      {/* ── Find / Replace bar ── */}
      {findOpen && (
        <div style={{
          background:'rgba(0,8,24,0.97)', borderBottom:'1px solid rgba(0,150,255,0.2)',
          padding:'5px 10px', display:'flex', flexDirection:'column', gap:4, flexShrink:0, zIndex:10,
        }}>
          {/* Find row */}
          <div style={{ display:'flex', gap:6, alignItems:'center' }}>
            <span style={{ fontSize:8, color:'#446688', letterSpacing:1, textTransform:'uppercase', width:36 }}>Find</span>
            <input ref={findInputRef} value={query} onChange={e => { setQuery(e.target.value); setMatchIdx(0); }}
              onKeyDown={handleFindKey} placeholder="search…"
              style={{ flex:1, background:'rgba(0,20,50,0.8)', border:'1px solid rgba(0,150,255,0.25)',
                color:'#a8d8f8', padding:'3px 7px', borderRadius:4, fontFamily:'monospace', fontSize:11, outline:'none',
                ...(query && !matches.length ? { borderColor:'rgba(255,80,80,0.5)', background:'rgba(60,0,0,0.4)' } : {}),
              }}/>
            {/* Options */}
            <button style={pillBtn(caseSensitive)} onClick={() => setCaseSensitive(v => !v)} title="Case sensitive">Aa</button>
            <button style={pillBtn(wholeWord)}     onClick={() => setWholeWord(v => !v)}     title="Whole word">\b</button>
            {/* Match count */}
            <span style={{ fontSize:9, color:'#446688', minWidth:60, textAlign:'right', fontFamily:'monospace' }}>{matchLabel}</span>
            {/* Nav */}
            <button onClick={() => gotoMatch(matchIdx - 1)} style={{ ...pillBtn(false), padding:'1px 8px' }} title="Previous (Shift+Enter)">▲</button>
            <button onClick={() => gotoMatch(matchIdx + 1)} style={{ ...pillBtn(false), padding:'1px 8px' }} title="Next (Enter)">▼</button>
            <button onClick={() => { setFindOpen(false); setReplaceOpen(false); taRef.current?.focus(); }}
              style={{ ...pillBtn(false), marginLeft:4 }}>✕</button>
          </div>

          {/* Replace row */}
          {replaceOpen && (
            <div style={{ display:'flex', gap:6, alignItems:'center' }}>
              <span style={{ fontSize:8, color:'#446688', letterSpacing:1, textTransform:'uppercase', width:36 }}>Repl</span>
              <input value={replaceVal} onChange={e => setReplaceVal(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') replaceOne(); if (e.key === 'Escape') { setFindOpen(false); setReplaceOpen(false); } }}
                placeholder="replace with…"
                style={{ flex:1, background:'rgba(0,20,50,0.8)', border:'1px solid rgba(0,150,255,0.25)',
                  color:'#a8d8f8', padding:'3px 7px', borderRadius:4, fontFamily:'monospace', fontSize:11, outline:'none' }}/>
              <button onClick={replaceOne} style={{ ...pillBtn(false), padding:'1px 8px' }}>Replace</button>
              <button onClick={replaceAll} style={{ ...pillBtn(false), padding:'1px 8px' }}>All ({matches.length})</button>
            </div>
          )}
        </div>
      )}

      {/* ── Multi-cursor status bar ── */}
      {cursors.length > 0 && (
        <div style={{ background:'rgba(0,60,120,0.3)', borderBottom:'1px solid rgba(0,150,255,0.15)',
          padding:'2px 10px', fontSize:8, color:'#00aaff', fontFamily:'monospace', flexShrink:0,
          display:'flex', justifyContent:'space-between' }}>
          <span>{cursors.length + 1} cursors active — type to edit all · Esc to cancel</span>
          <button onClick={() => setCursors([])} style={{ background:'none', border:'none', color:'#446688', cursor:'pointer', fontSize:8 }}>✕</button>
        </div>
      )}

      {/* ── Editor area ── */}
      <div ref={wrapRef} style={{ flex:1, position:'relative', overflow:'hidden', background:'#010b18' }}>

        {/* Syntax-highlighted layer */}
        <pre ref={hiRef} aria-hidden="true"
          style={{ ...BASE_STYLE, background:'#010b18', color:'#a8d8f8',
            overflow:'hidden', pointerEvents:'none', borderRadius:0 }}
          dangerouslySetInnerHTML={{ __html: hiHtml + '\n' }}
        />

        {/* Overlay canvas: find highlights + multi-cursor bars */}
        <canvas ref={markRef} style={{
          position:'absolute', top:0, left:0, right:0, bottom:0,
          width:'100%', height:'100%', pointerEvents:'none', zIndex:1,
        }}/>

        {/* Transparent textarea on top */}
        <textarea ref={taRef} value={value}
          onChange={e => { onChange(e.target.value); syncScroll(); }}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onClick={() => { if (cursors.length) setCursors([]); requestAnimationFrame(drawOverlay); }}
          onSelect={() => requestAnimationFrame(drawOverlay)}
          spellCheck={false}
          style={{ ...BASE_STYLE, background:'transparent', color:'transparent',
            caretColor:'#00e5ff', border:'none', outline:'none', resize:'none',
            tabSize:2, zIndex:2, overflow:'auto' }}
        />
      </div>

      {/* ── Status / shortcuts bar ── */}
      <div style={{
        background:'rgba(0,5,15,0.8)', borderTop:'1px solid rgba(0,50,100,0.2)',
        padding:'2px 10px', fontSize:8, color:'#1e3a55', fontFamily:'monospace',
        display:'flex', gap:12, flexShrink:0,
      }}>
        {[['Ctrl+/', 'comment'], ['Tab', 'indent'], ['Ctrl+Z', 'undo'], ['Ctrl+Y', 'redo'],
          ['Ctrl+F', 'find'], ['Ctrl+H', 'replace'], ['Ctrl+D', 'multi-cursor']].map(([k, v]) => (
          <span key={k}><span style={{ color:'#335566' }}>{k}</span> {v}</span>
        ))}
      </div>
    </div>
  );
}