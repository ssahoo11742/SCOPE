// ─────────────────────────────────────────────────────────────────────────────
// parseGroundStations — extracts GroundStation definitions from .sat source
//
// Syntax:
//   GroundStation GS1:
//     lat = 28.573
//     lon = -80.651
//     elevation_min = 5        # minimum elevation angle for LOS (degrees)
//     on_los_loss = queue      # "queue" | "drop"
//     send "<event>" to <Sat> at <time>yr [data <json>]
//     send "<event>" to <Sat> every <interval>yr [data <json>]
// ─────────────────────────────────────────────────────────────────────────────

export function parseGroundStations(src) {
  const stations = [];
  const lines = src.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const gsMatch = line.match(/^GroundStation\s+(\w+)\s*:/);
    if (!gsMatch) { i++; continue; }

    const name = gsMatch[1];
    const gs = {
      name,
      lat: 0,
      lon: 0,
      elevation_min: 5,
      on_los_loss: 'queue',   // 'queue' | 'drop'
      sends: [],              // { type:'at'|'every', event, sat, time, interval, data }
    };

    i++;
    while (i < lines.length) {
      const l = lines[i];
      // Stop at unindented non-empty line that isn't a sub-directive
      if (l.trim() !== '' && !l.match(/^\s+/) ) break;
      if (l.trim() === '') { i++; continue; }

      const kv = l.match(/^\s+([\w_]+)\s*=\s*(.+)/);
      if (kv) {
        const key = kv[1].trim();
        const val = kv[2].split('#')[0].trim();
        if      (key === 'lat')           gs.lat           = parseFloat(val);
        else if (key === 'lon')           gs.lon           = parseFloat(val);
        else if (key === 'elevation_min') gs.elevation_min = parseFloat(val);
        else if (key === 'on_los_loss')   gs.on_los_loss   = val.replace(/['"]/g,'');
        i++; continue;
      }

      // send "<event>" to <Sat> at <time>yr [data <json>]
      const sendAt = l.match(/^\s+send\s+"([^"]+)"\s+to\s+(\w+)\s+at\s+([\d.]+)yr(?:\s+data\s+(\{.+\}))?\s*(?:#.*)?$/);
      if (sendAt) {
        gs.sends.push({ type:'at', event:sendAt[1], sat:sendAt[2], time:parseFloat(sendAt[3]), data: sendAt[4] ? JSON.parse(sendAt[4]) : {} });
        i++; continue;
      }

      // send "<event>" to <Sat> every <interval>yr [data <json>]
      const sendEvery = l.match(/^\s+send\s+"([^"]+)"\s+to\s+(\w+)\s+every\s+([\d.]+)yr(?:\s+data\s+(\{.+\}))?\s*(?:#.*)?$/);
      if (sendEvery) {
        gs.sends.push({ type:'every', event:sendEvery[1], sat:sendEvery[2], interval:parseFloat(sendEvery[3]), data: sendEvery[4] ? JSON.parse(sendEvery[4]) : {} });
        i++; continue;
      }

      i++;
    }

    stations.push(gs);
  }

  return stations;
}