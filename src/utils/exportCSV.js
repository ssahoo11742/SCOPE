// ─────────────────────────────────────────────────────────────────────────────
// CSV EXPORT
// ─────────────────────────────────────────────────────────────────────────────

const EXPORT_FIELDS = ['time','x','y','z','vx','vy','vz','alt','lat','lon','pitch','yaw','roll','fuel','temperature'];

export function exportCSV(histories, satNames) {
  const rows = [['satellite', ...EXPORT_FIELDS].join(',')];

  histories.forEach((h, si) => {
    h.forEach(d => {
      rows.push([
        satNames[si] || `SAT${si}`,
        ...EXPORT_FIELDS.map(f => (d[f] ?? '').toString().slice(0, 12))
      ].join(','));
    });
  });

  const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'satscript_sim.csv';
  a.click();
}