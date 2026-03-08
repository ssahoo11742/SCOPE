// ─────────────────────────────────────────────────────────────────────────────
// SYNTAX HIGHLIGHTER — single-pass tokenizer
// ─────────────────────────────────────────────────────────────────────────────

const KEYWORDS = new Set([
  'if','else','let','true','false','self','import','Simulate','Config','Sync',
  'add_event','for','while','in','return','emit','break','continue',
]);

const BUILTIN_FNS = new Set([
  'range','len','sorted','sum','min','max','abs','round','floor','ceil',
  'sqrt','sin','cos','tan','log','mean','stdev','random','print','str','int','float',
]);

function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function span(color, text) {
  return `<span style="color:${color}">${text}</span>`;
}

const MULTI_KEYWORDS = [
  'New Satellite','New Module','Create new object','ManeuverTo',
  'GroundStation','send_message','add_event','Simulate','import','Config','Sync',
];

function tokenizeLine(line) {
  if (line.trimStart().startsWith('#')) return span('#5a7a5a', escHtml(line));

  let out = '', i = 0;

  while (i < line.length) {
    const ch = line[i];

    // String literal
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < line.length && line[j] !== ch) { if (line[j] === '\\') j++; j++; }
      j++;
      out += span('#e0a060', escHtml(line.slice(i, j)));
      i = j; continue;
    }

    // Inline comment
    if (ch === '#') { out += span('#5a7a5a', escHtml(line.slice(i))); break; }

    // Arrow ->
    if (ch === '-' && line[i+1] === '>') { out += span('#c586c0', '-&gt;'); i += 2; continue; }

    // Colon at end of control-flow line (for/while/if)
    if (ch === ':') { out += span('#c586c0', ':'); i++; continue; }

    // Word / keyword
    if (/[A-Za-z_]/.test(ch)) {
      // Multi-word keywords first
      let matched = false;
      for (const kw of MULTI_KEYWORDS) {
        if (line.startsWith(kw, i)) {
          const after = line[i + kw.length];
          if (!after || /\W/.test(after)) {
            out += span('#569cd6', escHtml(kw));
            i += kw.length; matched = true; break;
          }
        }
      }
      if (matched) continue;

      let j = i;
      while (j < line.length && /\w/.test(line[j])) j++;
      const word = line.slice(i, j);

      if (KEYWORDS.has(word)) {
        // control flow keywords get a distinct colour
        const isControl = ['for','while','if','else','return','break','continue','in'].includes(word);
        const isEmit    = word === 'emit';
        out += span(isEmit ? '#dcdcaa' : isControl ? '#c586c0' : '#569cd6', escHtml(word));
      } else if (BUILTIN_FNS.has(word)) {
        out += span('#dcdcaa', escHtml(word)); // builtin fn — yellow
      } else {
        out += escHtml(word);
      }
      i = j; continue;
    }

    // Number
    if (/\d/.test(ch)) {
      let j = i;
      while (j < line.length && /[\d.]/.test(line[j])) j++;
      out += span('#b5cea8', escHtml(line.slice(i, j)));
      i = j; continue;
    }

    out += escHtml(ch);
    i++;
  }

  return out;
}

export function highlight(code) {
  return code.split('\n').map(tokenizeLine).join('\n');
}