// ─────────────────────────────────────────────────────────────────────────────
// Ground Station Runtime
// Computes line-of-sight, contact windows, and message delivery for each GS
// ─────────────────────────────────────────────────────────────────────────────

const RE = 6371; // km

// Convert lat/lon (degrees) to ECEF XYZ (km)
function latLonToECEF(lat, lon) {
  const φ = lat * Math.PI / 180;
  const λ = lon * Math.PI / 180;
  return {
    x: RE * Math.cos(φ) * Math.cos(λ),
    y: RE * Math.cos(φ) * Math.sin(λ),
    z: RE * Math.sin(φ),
  };
}

// Dot product
function dot(a, b) { return a.x*b.x + a.y*b.y + a.z*b.z; }

// Vector magnitude
function mag(v) { return Math.sqrt(v.x*v.x + v.y*v.y + v.z*v.z); }

// Elevation angle (degrees) from GS to satellite
// Returns negative if below horizon
function elevationAngle(gsECEF, satPos) {
  // Vector from GS to sat
  const dx = satPos.x - gsECEF.x;
  const dy = satPos.y - gsECEF.y;
  const dz = satPos.z - gsECEF.z;
  const range = Math.sqrt(dx*dx + dy*dy + dz*dz);

  // GS surface normal (unit vector from Earth center to GS)
  const gsMag = mag(gsECEF);
  const nx = gsECEF.x / gsMag;
  const ny = gsECEF.y / gsMag;
  const nz = gsECEF.z / gsMag;

  // Elevation = angle between GS-to-sat vector and local horizontal
  const sinEl = (dx*nx + dy*ny + dz*nz) / range;
  return Math.asin(Math.max(-1, Math.min(1, sinEl))) * 180 / Math.PI;
}

// Distance from GS to satellite (km)
function gsSatDistance(gsECEF, satPos) {
  const dx = satPos.x - gsECEF.x;
  const dy = satPos.y - gsECEF.y;
  const dz = satPos.z - gsECEF.z;
  return Math.sqrt(dx*dx + dy*dy + dz*dz);
}

// ─────────────────────────────────────────────────────────────────────────────
// Main: process ground stations against simulation histories
// Returns: { contacts, gsMessages, losByFrame }
//   contacts:    [ { gs, sat, start, end, maxEl, minDist } ]
//   gsMessages:  [ { gs, sat, event, time, delivered, reason, data } ]
//   losByFrame:  { satName: [ { gsName, inLOS, elevation, distance } ] }[] indexed by frame
// ─────────────────────────────────────────────────────────────────────────────
export function processGroundStations(groundStations, histories, satNames) {
  if (!groundStations?.length) return { contacts: [], gsMessages: [], losByFrame: [] };

  const frameCount = histories[0]?.length || 0;
  const contacts = [];
  const gsMessages = [];

  // Pre-compute ECEF for each GS
  const gsECEF = groundStations.map(gs => latLonToECEF(gs.lat, gs.lon));

  // losByFrame[frameIdx] = [ { gsName, satName, inLOS, elevation, distance } ]
  const losByFrame = Array.from({ length: frameCount }, () => []);

  // Track contact windows: contactState[gsIdx][satIdx] = { inContact, startFrame, maxEl, minDist }
  const contactState = groundStations.map(() => satNames.map(() => ({ inContact: false, startFrame: 0, maxEl: -90, minDist: Infinity })));

  // Track queued messages per GS: queuedMsgs[gsIdx][satIdx] = [{ event, data }]
  const queuedMsgs = groundStations.map(() => satNames.map(() => []));

  // Build "every" message schedule: nextSendTime[gsIdx][sendIdx] = float (years)
  const nextSendTime = groundStations.map(gs =>
    gs.sends.map(s => s.type === 'every' ? s.time ?? 0 : null)
  );

  for (let fi = 0; fi < frameCount; fi++) {
    for (let si = 0; si < satNames.length; si++) {
      const frame = histories[si]?.[fi];
      if (!frame) continue;
      const satPos = { x: frame.x, y: frame.y, z: frame.z };
      const t = frame.time;

      for (let gi = 0; gi < groundStations.length; gi++) {
        const gs = groundStations[gi];
        const ecef = gsECEF[gi];
        const el = elevationAngle(ecef, satPos);
        const dist = gsSatDistance(ecef, satPos);
        const inLOS = el >= gs.elevation_min;

        losByFrame[fi].push({ gsName: gs.name, satName: satNames[si], inLOS, elevation: el, distance: dist });

        const cs = contactState[gi][si];

        // Contact window tracking
        if (inLOS && !cs.inContact) {
          cs.inContact = true;
          cs.startFrame = fi;
          cs.maxEl = el;
          cs.minDist = dist;
        } else if (inLOS && cs.inContact) {
          cs.maxEl = Math.max(cs.maxEl, el);
          cs.minDist = Math.min(cs.minDist, dist);
        } else if (!inLOS && cs.inContact) {
          cs.inContact = false;
          contacts.push({
            gs: gs.name, sat: satNames[si],
            startTime: histories[si][cs.startFrame].time,
            endTime: t,
            maxEl: cs.maxEl,
            minDist: cs.minDist,
          });

          // Deliver queued messages if queue mode
          if (gs.on_los_loss === 'queue') {
            // Next contact starts — deliver on contact open (handled below)
          }
        }

        // Message scheduling
        for (let mi = 0; mi < gs.sends.length; mi++) {
          const send = gs.sends[mi];
          if (send.sat !== satNames[si]) continue;

          let shouldSend = false;

          if (send.type === 'at') {
            // Fire once when we pass the scheduled time
            if (!send._fired && t >= send.time) {
              send._fired = true;
              shouldSend = true;
            }
          } else if (send.type === 'every') {
            if (t >= (nextSendTime[gi][mi] ?? 0)) {
              nextSendTime[gi][mi] = t + send.interval;
              shouldSend = true;
            }
          }

          if (shouldSend) {
            if (inLOS) {
              gsMessages.push({
                gs: gs.name, sat: satNames[si],
                event: send.event, time: t,
                delivered: true, queued: false,
                reason: `elevation ${el.toFixed(1)}°, dist ${dist.toFixed(0)}km`,
                data: send.data || {},
              });
            } else if (gs.on_los_loss === 'queue') {
              queuedMsgs[gi][si].push({ event: send.event, time: t, data: send.data || {} });
            } else {
              gsMessages.push({
                gs: gs.name, sat: satNames[si],
                event: send.event, time: t,
                delivered: false, queued: false,
                reason: 'out of LOS — dropped',
                data: send.data || {},
              });
            }
          }
        }

        // Deliver queued messages on LOS acquisition
        if (inLOS && queuedMsgs[gi][si].length > 0) {
          while (queuedMsgs[gi][si].length > 0) {
            const q = queuedMsgs[gi][si].shift();
            gsMessages.push({
              gs: gs.name, sat: satNames[si],
              event: q.event, time: t,
              delivered: true, queued: true,
              reason: `queued from T=${q.time.toFixed(3)}yr, delivered at elevation ${el.toFixed(1)}°`,
              data: q.data,
            });
          }
        }
      }
    }
  }

  // Close any still-open contact windows
  for (let gi = 0; gi < groundStations.length; gi++) {
    for (let si = 0; si < satNames.length; si++) {
      const cs = contactState[gi][si];
      if (cs.inContact && histories[si]?.length) {
        const lastFrame = histories[si][histories[si].length - 1];
        contacts.push({
          gs: groundStations[gi].name, sat: satNames[si],
          startTime: histories[si][cs.startFrame].time,
          endTime: lastFrame.time,
          maxEl: cs.maxEl,
          minDist: cs.minDist,
        });
      }
    }
  }

  return { contacts, gsMessages, losByFrame };
}