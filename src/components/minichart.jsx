// ─────────────────────────────────────────────────────────────────────────────
// MiniChart — lightweight sparkline with gradient fill
// ─────────────────────────────────────────────────────────────────────────────

export default function MiniChart({ data, field, color, label, unit = '' }) {
  if (!data || data.length < 2) return null;
  const vals = data.map(d => d[field]).filter(isFinite);
  if (!vals.length) return null;

  const mn = Math.min(...vals), mx = Math.max(...vals), rng = mx - mn || 1;
  const W = 220, H = 48;
  const pts = vals.map((v, i) => `${(i/(vals.length-1))*W},${H-((v-mn)/rng)*H}`).join(' ');

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 1 }}>
        <span style={{ fontSize: 9, color: '#8899aa', fontFamily: 'monospace', letterSpacing: 1, textTransform: 'uppercase' }}>
          {label}
        </span>
        <span style={{ fontSize: 11, color, fontFamily: 'monospace', fontWeight: 700 }}>
          {vals[vals.length-1].toFixed(3)}{unit}
        </span>
      </div>
      <svg width={W} height={H} style={{ display: 'block', borderRadius: 3, background: 'rgba(0,0,0,0.2)' }}>
        <defs>
          <linearGradient id={`g${field}${color}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor={color} stopOpacity="0.3" />
            <stop offset="100%" stopColor={color} stopOpacity="0"   />
          </linearGradient>
        </defs>
        <polygon  points={`0,${H} ${pts} ${W},${H}`} fill={`url(#g${field}${color})`} />
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </div>
  );
}