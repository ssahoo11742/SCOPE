import { useRef, useEffect } from "react";
import { RE, GM } from '../constants.js';
import { SAT_COLORS } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// OrbitCanvas2D — isometric/orthographic 3D projection painted on a 2D canvas
// Drag to rotate the camera angle
// ─────────────────────────────────────────────────────────────────────────────

export default function OrbitCanvas2D({ histories, satNames, playhead }) {
  const ref    = useRef(null);
  const camRef  = useRef({ theta: 0.6, phi: 1.1 });
  const dragRef = useRef(null);

  function project(x, y, z, W, H, scale) {
    const { theta, phi } = camRef.current;
    const rx =  x*Math.cos(theta) + y*Math.sin(theta);
    const rz = -x*Math.sin(theta)*Math.cos(phi) + y*Math.cos(theta)*Math.cos(phi) - z*Math.sin(phi);
    return [W/2 + rx*scale, H/2 - rz*scale];
  }

  function draw() {
    if (!ref.current || !histories?.length) return;
    const c = ref.current, ctx = c.getContext('2d'), W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#040c18'; ctx.fillRect(0, 0, W, H);

    // Deterministic stars
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect((Math.sin(i*137.5)*0.5+0.5)*W, (Math.cos(i*137.5)*0.5+0.5)*H, 1, 1);
    }

    let maxR = 7500;
    histories.forEach(h => {
      if (h.length) {
        const mx = Math.max(...h.map(d => d.r||0).filter(isFinite));
        if (mx > maxR) maxR = mx;
      }
    });
    const scale = (Math.min(W, H)/2) * 0.78 / maxR;
    if (!isFinite(scale) || scale <= 0) return;

    // Earth
    const er = RE * scale;
    if (!isFinite(er) || er <= 0) return;
    const eg = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, er);
    eg.addColorStop(0,   '#1a4a8a');
    eg.addColorStop(0.55,'#1a6a3a');
    eg.addColorStop(1,   '#0a1e40');
    ctx.beginPath(); ctx.arc(W/2, H/2, er, 0, Math.PI*2); ctx.fillStyle = eg; ctx.fill();

    // Atmosphere glow
    const ag = ctx.createRadialGradient(W/2, H/2, er, W/2, H/2, er*1.07);
    ag.addColorStop(0, 'rgba(30,120,255,0.18)'); ag.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath(); ctx.arc(W/2, H/2, er*1.07, 0, Math.PI*2); ctx.fillStyle = ag; ctx.fill();

    // Equator hint ring
    ctx.setLineDash([2, 4]); ctx.strokeStyle = 'rgba(0,100,200,0.2)'; ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let a = 0; a <= 360; a += 3) {
      const rad = a * Math.PI/180;
      const [px, py] = project(RE*Math.cos(rad), RE*Math.sin(rad), 0, W, H, scale);
      a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke(); ctx.setLineDash([]);

    // Orbit trails + satellite dots
    histories.forEach((h, si) => {
      if (!h.length) return;
      const col = SAT_COLORS[si % SAT_COLORS.length];
      const endIdx = Math.floor(playhead * h.length);
      const simDurMin    = (h[h.length-1]?.time || 1) * 365.25*24*60;
      const firstR       = h[0] ? Math.sqrt(h[0].x**2+h[0].y**2+h[0].z**2) : 6771;
      const orbitPeriodMin = 2*Math.PI*Math.sqrt(firstR**3/GM) / 60;
      const ptsPerOrbit  = Math.max(50, Math.floor(h.length / (simDurMin/orbitPeriodMin)));
      const slice = h.slice(Math.max(0, endIdx - ptsPerOrbit*3), endIdx+1);

      ctx.beginPath(); ctx.strokeStyle = col+'88'; ctx.lineWidth = 1.2;
      slice.forEach((d, i) => {
        if (!isFinite(d.x)) return;
        const [px, py] = project(d.x, d.y, d.z, W, H, scale);
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Current position dot
      const last = slice[slice.length-1];
      if (last && isFinite(last.x)) {
        const [sx, sy] = project(last.x, last.y, last.z, W, H, scale);
        ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI*2); ctx.fillStyle = col; ctx.fill();
        ctx.beginPath(); ctx.arc(sx, sy, 9, 0, Math.PI*2); ctx.strokeStyle = col+'55'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = col; ctx.font = '9px monospace';
        ctx.fillText(satNames[si] || 'SAT', sx+11, sy+4);
      }
    });

    // Axis labels
    ctx.font = '8px monospace'; ctx.fillStyle = 'rgba(0,150,255,0.4)';
    const axLen = RE * 0.7;
    const [xx, xy] = project(axLen,0,0,W,H,scale); ctx.fillText('X',xx,xy);
    const [yx, yy] = project(0,axLen,0,W,H,scale); ctx.fillText('Y',yx,yy);
    const [zx, zy] = project(0,0,axLen,W,H,scale); ctx.fillText('Z',zx,zy);
  }

  useEffect(() => { draw(); }, [histories, satNames, playhead]);

  function onMouseDown(e) { dragRef.current = { x: e.clientX, y: e.clientY, ...camRef.current }; }
  function onMouseMove(e) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x, dy = e.clientY - dragRef.current.y;
    camRef.current.theta = dragRef.current.theta - dx*0.008;
    camRef.current.phi   = Math.max(0.1, Math.min(Math.PI-0.1, dragRef.current.phi + dy*0.008));
    draw();
  }
  function onMouseUp() { dragRef.current = null; }

  return (
    <div>
      <canvas ref={ref} width={320} height={320}
        style={{ borderRadius: 10, border: '1px solid rgba(0,200,255,0.12)', display: 'block', cursor: 'grab' }}
        onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}
      />
      <div style={{ fontSize: 8, color: '#335566', marginTop: 4 }}>drag to rotate view</div>
    </div>
  );
}