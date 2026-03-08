import { useRef, useEffect, useMemo, useState } from "react";
import { SAT_COLORS } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// GroundTrack — equirectangular projection
//   • Three view modes: tracks + heatmap | heatmap only | tracks only
//   • Ground tracks + playhead position
//   • Ground station coverage circles + LOS lines
//   • Coverage heatmap: how often each lat/lon cell is observed by any sat
// ─────────────────────────────────────────────────────────────────────────────

const GS_COLORS = ['#ffcc44','#ff6644','#44ffcc','#ff44cc','#88ff44','#4488ff'];
const W = 560, H = 280;

// ── Geometry helpers ──────────────────────────────────────────────────────
function earthHalfAngle(altKm, halfAngleDeg) {
  const RE = 6371;
  const sinRho = Math.min(1, Math.sin(halfAngleDeg * Math.PI / 180) * (RE + altKm) / RE);
  return Math.asin(sinRho) * 180 / Math.PI;
}

function coverageRadiusDeg(alt, elMin) {
  const RE = 6371;
  const rho = Math.acos(RE / (RE + alt));
  return Math.max(0, (rho - elMin * Math.PI / 180) * 180 / Math.PI);
}

function toXY(lat, lon) {
  return { x: (lon + 180) / 360 * W, y: (90 - lat) / 180 * H };
}

// ── Heatmap computation ───────────────────────────────────────────────────
function computeHeatmap(histories, satellites, COLS = 180, ROWS = 90) {
  const grid = new Float32Array(ROWS * COLS);
  if (!histories?.length) return { grid, COLS, ROWS, maxVal: 0 };

  histories.forEach((hist, si) => {
    if (!hist?.length) return;
    const satCfg    = satellites?.[si];
    const halfAngle = satCfg?.sensorCone?.halfAngle ?? 30;
    const step      = Math.max(1, Math.floor(hist.length / 2000));

    for (let fi = 0; fi < hist.length; fi += step) {
      const d = hist[fi];
      if (!isFinite(d.lat) || !isFinite(d.lon)) continue;
      const alt     = d.alt || satCfg?.altitude || 400;
      const footDeg = earthHalfAngle(alt, halfAngle);
      const rowMin  = Math.max(0, Math.floor((90 - (d.lat + footDeg)) / 180 * ROWS));
      const rowMax  = Math.min(ROWS - 1, Math.floor((90 - (d.lat - footDeg)) / 180 * ROWS));

      for (let row = rowMin; row <= rowMax; row++) {
        const cellLat  = 90 - (row + 0.5) / ROWS * 180;
        const dLat     = Math.abs(cellLat - d.lat);
        if (dLat > footDeg) continue;
        const cosCorr   = Math.max(0.01, Math.cos(cellLat * Math.PI / 180));
        const lonSpan   = footDeg / cosCorr;
        const colCenter = (d.lon + 180) / 360 * COLS;
        const colMin    = Math.floor(colCenter - lonSpan / 360 * COLS);
        const colMax    = Math.ceil(colCenter  + lonSpan / 360 * COLS);

        for (let col = colMin; col <= colMax; col++) {
          const dLon    = Math.abs((col + 0.5) / COLS * 360 - 180 - d.lon);
          const effDLon = Math.min(dLon, 360 - dLon) * cosCorr;
          if (Math.sqrt(dLat * dLat + effDLon * effDLon) <= footDeg) {
            const c = ((col % COLS) + COLS) % COLS;
            grid[row * COLS + c] += 1;
          }
        }
      }
    }
  });

  const maxVal = Math.max(1, ...grid);
  return { grid, COLS, ROWS, maxVal };
}

// ── Heatmap colour ramp: blue → cyan → green → yellow → red ──────────────
function heatColour(v) {
  let r, g, b;
  if      (v < 0.25) { const t = v / 0.25;        r = 0;              g = Math.round(t * 180);       b = Math.round(100 + t * 155); }
  else if (v < 0.5)  { const t = (v - 0.25)/0.25; r = 0;              g = Math.round(180 + t * 55);  b = Math.round(255 - t * 255); }
  else if (v < 0.75) { const t = (v - 0.5) /0.25; r = Math.round(t * 255); g = 235;               b = 0; }
  else               { const t = (v - 0.75)/0.25; r = 255;            g = Math.round(235 - t * 235); b = 0; }
  return { r, g, b };
}

function renderHeatmapImageData(grid, COLS, ROWS, maxVal) {
  const imgData = new ImageData(COLS, ROWS);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const v = grid[row * COLS + col] / maxVal;
      if (v < 0.01) continue;
      const { r, g, b } = heatColour(v);
      const alpha = Math.round(30 + v * 160);
      const i = (row * COLS + col) * 4;
      imgData.data[i]   = r;
      imgData.data[i+1] = g;
      imgData.data[i+2] = b;
      imgData.data[i+3] = alpha;
    }
  }
  return imgData;
}

// ── Canvas sub-renderers ──────────────────────────────────────────────────
function drawGrid(ctx) {
  ctx.strokeStyle = 'rgba(0,80,160,0.12)';
  ctx.lineWidth   = 0.5;
  for (let lon = -180; lon <= 180; lon += 30) {
    const x = (lon + 180) / 360 * W;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let lat = -90; lat <= 90; lat += 30) {
    const y = (90 - lat) / 180 * H;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,100,200,0.22)';
  ctx.lineWidth   = 1;
  ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
}

function drawTracks(ctx, histories, satNames, satellites, playhead) {
  if (!histories?.length) return;
  histories.forEach((hist, si) => {
    if (!hist?.length) return;
    const color    = SAT_COLORS[si % SAT_COLORS.length];
    const frameIdx = Math.min(Math.floor(playhead * (hist.length - 1)), hist.length - 1);

    ctx.strokeStyle = color + '99';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    let penUp = true, prevLon = null;
    hist.forEach(d => {
      if (!isFinite(d.lat) || !isFinite(d.lon)) { penUp = true; return; }
      const { x, y } = toXY(d.lat, d.lon);
      if (penUp || (prevLon !== null && Math.abs(d.lon - prevLon) > 180)) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      penUp = false; prevLon = d.lon;
    });
    ctx.stroke();

    const cur = hist[frameIdx];
    if (!cur || !isFinite(cur.lat)) return;
    const { x, y } = toXY(cur.lat, cur.lon);
    const satCfg   = satellites?.[si];

    if (satCfg?.sensorCone) {
      const alt     = cur.alt || satCfg.altitude || 400;
      const footDeg = earthHalfAngle(alt, satCfg.sensorCone.halfAngle);
      ctx.beginPath();
      ctx.ellipse(x, y, footDeg / 360 * W * 2, footDeg / 180 * H * 2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = color + 'aa'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
      ctx.stroke();
      ctx.fillStyle = color + '18'; ctx.fill();
    }

    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 0.5; ctx.stroke();
    ctx.fillStyle = color; ctx.font = '8px monospace';
    ctx.fillText(satNames[si], x + 5, y - 3);
  });
}

function drawPositionDots(ctx, histories, satNames, playhead) {
  if (!histories?.length) return;
  histories.forEach((hist, si) => {
    if (!hist?.length) return;
    const color    = SAT_COLORS[si % SAT_COLORS.length];
    const frameIdx = Math.min(Math.floor(playhead * (hist.length - 1)), hist.length - 1);
    const d = hist[frameIdx];
    if (!d || !isFinite(d.lat)) return;
    const { x, y } = toXY(d.lat, d.lon);
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = color + '66'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = color; ctx.font = '8px monospace';
    ctx.fillText(satNames[si], x + 7, y + 3);
  });
}

function drawGroundStations(ctx, groundStations, histories, satNames, playhead, losByFrame) {
  if (!groundStations?.length) return;
  const frameIdx   = histories?.[0]
    ? Math.min(Math.floor(playhead * (histories[0].length - 1)), histories[0].length - 1)
    : 0;
  const currentLOS = losByFrame?.[frameIdx] || [];
  const avgAlt     = histories?.[0]?.[frameIdx]?.alt || 550;

  groundStations.forEach((gs, gi) => {
    const color    = GS_COLORS[gi % GS_COLORS.length];
    const { x, y } = toXY(gs.lat, gs.lon);
    const covDeg   = coverageRadiusDeg(avgAlt, gs.elevation_min ?? 5);
    const hasLOS   = currentLOS.some(l => l.gsName === gs.name && l.inLOS);

    ctx.beginPath();
    ctx.ellipse(x, y, covDeg / 360 * W, covDeg / 180 * H, 0, 0, Math.PI * 2);
    ctx.strokeStyle = hasLOS ? color + 'cc' : color + '30';
    ctx.lineWidth   = hasLOS ? 1.5 : 0.8;
    ctx.setLineDash(hasLOS ? [] : [3, 3]);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = hasLOS ? color + '14' : color + '07';
    ctx.fill();

    if (hasLOS) {
      currentLOS.filter(l => l.gsName === gs.name && l.inLOS).forEach(l => {
        const si = satNames.indexOf(l.satName); if (si < 0) return;
        const hh = histories[si]; if (!hh?.length) return;
        const sf = hh[Math.min(Math.floor(playhead * (hh.length - 1)), hh.length - 1)];
        if (!sf || !isFinite(sf.lat)) return;
        const { x: sx, y: sy } = toXY(sf.lat, sf.lon);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(sx, sy);
        ctx.strokeStyle = SAT_COLORS[si % SAT_COLORS.length] + 'aa';
        ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
      });
    }

    ctx.beginPath();
    ctx.moveTo(x, y - 7); ctx.lineTo(x - 5, y + 4); ctx.lineTo(x + 5, y + 4); ctx.closePath();
    ctx.fillStyle   = hasLOS ? color : color + '80'; ctx.fill();
    ctx.strokeStyle = hasLOS ? '#fff' : color + '55';
    ctx.lineWidth   = hasLOS ? 1 : 0.5; ctx.stroke();
    ctx.fillStyle   = color;
    ctx.font        = `${hasLOS ? 'bold ' : ''}8px monospace`;
    ctx.fillText(gs.name, x + 7, y + 4);

    if (hasLOS) {
      const le = currentLOS.find(l => l.gsName === gs.name && l.inLOS);
      if (le) {
        ctx.fillStyle = color + 'bb'; ctx.font = '7px monospace';
        ctx.fillText(`${le.elevation.toFixed(0)}° ${le.distance.toFixed(0)}km`, x + 7, y + 13);
      }
    }
  });
}

function drawHeatmapLegend(ctx) {
  const lx = 8, ly = H - 20, lw = 80, lh = 8;
  const grad = ctx.createLinearGradient(lx, 0, lx + lw, 0);
  grad.addColorStop(0,    'rgba(0,100,200,0.7)');
  grad.addColorStop(0.33, 'rgba(0,235,200,0.7)');
  grad.addColorStop(0.66, 'rgba(255,235,0,0.7)');
  grad.addColorStop(1,    'rgba(255,0,0,0.7)');
  ctx.fillStyle = grad; ctx.fillRect(lx, ly, lw, lh);
  ctx.strokeStyle = 'rgba(0,100,200,0.3)'; ctx.lineWidth = 0.5; ctx.strokeRect(lx, ly, lw, lh);
  ctx.fillStyle = 'rgba(150,200,255,0.7)'; ctx.font = '7px monospace';
  ctx.fillText('coverage: low', lx, ly - 2);
  ctx.fillText('high', lx + lw - 18, ly - 2);
}

// ── Mode button ───────────────────────────────────────────────────────────
function ModeBtn({ label, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      background:    active ? 'rgba(0,150,255,0.18)' : 'rgba(0,20,50,0.35)',
      border:        `1px solid ${active ? 'rgba(0,150,255,0.5)' : 'rgba(0,80,150,0.2)'}`,
      color:         active ? '#44ccff' : '#446688',
      padding:       '3px 9px',
      borderRadius:  4,
      cursor:        'pointer',
      fontFamily:    'monospace',
      fontSize:      9,
      fontWeight:    active ? 700 : 400,
      letterSpacing: 0.4,
    }}>
      {label}
    </button>
  );
}

// ── Main component ────────────────────────────────────────────────────────
export default function GroundTrack({ histories, satNames, playhead, groundStations, losByFrame, satellites }) {
  const canvasRef = useRef(null);
  const [viewMode, setViewMode] = useState('both'); // 'both' | 'heatmap' | 'tracks'

  const showHeatmap = viewMode === 'both' || viewMode === 'heatmap';
  const showTracks  = viewMode === 'both' || viewMode === 'tracks';

  const heatmap = useMemo(
    () => computeHeatmap(histories, satellites),
    [histories, satellites]
  );

  const hmCanvas = useMemo(() => {
    if (!heatmap.maxVal) return null;
    const { grid, COLS, ROWS, maxVal } = heatmap;
    const c = document.createElement('canvas');
    c.width = COLS; c.height = ROWS;
    c.getContext('2d').putImageData(renderHeatmapImageData(grid, COLS, ROWS, maxVal), 0, 0);
    return c;
  }, [heatmap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = '#020c1a';
    ctx.fillRect(0, 0, W, H);

    if (showHeatmap && hmCanvas && heatmap.maxVal > 0) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(hmCanvas, 0, 0, W, H);
      ctx.restore();
    }

    drawGrid(ctx);
    drawGroundStations(ctx, groundStations, histories, satNames, playhead, losByFrame);

    if (showTracks) {
      drawTracks(ctx, histories, satNames, satellites, playhead);
    } else {
      drawPositionDots(ctx, histories, satNames, playhead);
    }

    if (showHeatmap && heatmap.maxVal > 0) drawHeatmapLegend(ctx);

    ctx.strokeStyle = 'rgba(0,100,200,0.2)'; ctx.lineWidth = 1; ctx.strokeRect(0, 0, W, H);

  }, [histories, satNames, playhead, groundStations, losByFrame, satellites, hmCanvas, heatmap, showHeatmap, showTracks]);

  return (
    <div>
      {/* View mode toggle */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 7, alignItems: 'center' }}>
        <ModeBtn label="TRACKS + HEATMAP" active={viewMode === 'both'}    onClick={() => setViewMode('both')} />
        <ModeBtn label="HEATMAP ONLY"     active={viewMode === 'heatmap'} onClick={() => setViewMode('heatmap')} />
        <ModeBtn label="TRACKS ONLY"      active={viewMode === 'tracks'}  onClick={() => setViewMode('tracks')} />
        <span style={{ marginLeft: 'auto', fontSize: 8, color: '#1e3a55', fontFamily: 'monospace' }}>
          {viewMode === 'heatmap' ? 'full mission coverage · dots = current position'
           : viewMode === 'tracks' ? 'ground tracks · circles = GS visibility'
           : 'tracks + sensor coverage heatmap'}
        </span>
      </div>

      <canvas ref={canvasRef} width={W} height={H}
        style={{ width: '100%', maxWidth: W, borderRadius: 6, border: '1px solid rgba(0,150,255,0.12)', display: 'block' }}
      />

      {/* Legend row */}
      <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {satNames?.map((n, i) => {
          const cone = satellites?.[i]?.sensorCone;
          return (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8, fontFamily: 'monospace', color: SAT_COLORS[i % SAT_COLORS.length] }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: SAT_COLORS[i % SAT_COLORS.length] }} />
              {n}{cone && <span style={{ opacity: 0.55 }}> {cone.halfAngle}° fov</span>}
            </div>
          );
        })}
        {groundStations?.map((gs, i) => (
          <div key={gs.name} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 8, fontFamily: 'monospace', color: GS_COLORS[i % GS_COLORS.length] }}>
            <div style={{ width: 6, height: 6, background: GS_COLORS[i % GS_COLORS.length], clipPath: 'polygon(50% 0%,0% 100%,100% 100%)' }} />
            {gs.name} ({gs.lat?.toFixed(1)}°, {gs.lon?.toFixed(1)}°)
          </div>
        ))}
        {heatmap.maxVal > 0 && (
          <div style={{ marginLeft: 'auto', fontSize: 8, fontFamily: 'monospace', color: 'rgba(100,180,255,0.5)' }}>
            heatmap · peak {heatmap.maxVal.toFixed(0)} obs
          </div>
        )}
      </div>
    </div>
  );
}