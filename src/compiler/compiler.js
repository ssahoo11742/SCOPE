// ─────────────────────────────────────────────────────────────────────────────
// SATSCRIPT COMPILER
// ─────────────────────────────────────────────────────────────────────────────

export function compileSatScriptFS(files, entry = "main.sat") {
  const resolved = new Set();
  const objects = {}, modules = {};
  const simConfig = { duration:1, messages:[], drag:false, j2:false };
  const satellites = [];
  const maneuvers  = []; // [{ sat, toAlt, toInc, fromAlt, fromInc, note }]

  function parseFile(fname) {
    if (resolved.has(fname)) return;
    resolved.add(fname);
    const src = files[fname];
    if (!src) throw new Error(`Import not found: "${fname}"`);

    const lines = src.split('\n');
    let ctx = null, method = null, body = [];

    function flush() {
      if (!ctx || !method) return;
      const tgt = ctx.type==='object' ? objects : modules;
      if (!tgt[ctx.name]) tgt[ctx.name]={methods:{}};
      tgt[ctx.name].methods[method] = body.join('\n');
      method=null; body=[];
    }

    for (let i = 0; i < lines.length; i++) {
      const raw=lines[i], t=raw.trim();
      if (!t||t.startsWith('#')||t.startsWith('//')) continue;
      const c = t.replace(/#.*$/,'').trim();

      // import
      const imp = c.match(/^import\s+["'](.+?)["']$/);
      if (imp) {
        flush();
        const dir=fname.includes('/')?fname.replace(/\/[^/]+$/,''):'';
        let p=imp[1];
        if(!p.startsWith('/')&&dir) p=dir+'/'+p;
        parseFile(p.replace(/\/\//g,'/'));
        continue;
      }

      // Config block
      if (c==='Config {'||c.startsWith('Config{')) continue;
      const cfgDrag=c.match(/^\s*drag\s*:\s*(true|false)/);
      if (cfgDrag){simConfig.drag=cfgDrag[1]==='true';continue;}
      const cfgJ2=c.match(/^\s*j2\s*:\s*(true|false)/);
      if (cfgJ2){simConfig.j2=cfgJ2[1]==='true';continue;}
      if (c==='}') continue;

      // Simulate(n)
      const sim=c.match(/^Simulate\((.+?)\)$/);
      if (sim){simConfig.duration=parseFloat(sim[1]);continue;}

      // send_message (4-arg with data)
      const sm4=c.match(/^send_message\(["'](.+?)["'],\s*["'](.+?)["'],\s*([\d.]+)\s*,\s*(\{.*\})\s*\)$/);
      if (sm4){let d={};try{d=JSON.parse(sm4[4].replace(/([{,]\s*)(\w+)\s*:/g,'$1"$2":'));}catch{}simConfig.messages.push({sat:sm4[1],event:sm4[2],time:parseFloat(sm4[3]),data:d});continue;}

      // send_message (3-arg)
      const sm3=c.match(/^send_message\(["'](.+?)["'],\s*["'](.+?)["'],\s*([\d.]+)\s*\)$/);
      if (sm3){simConfig.messages.push({sat:sm3[1],event:sm3[2],time:parseFloat(sm3[3]),data:{}});continue;}

      // send_message (legacy 2-arg broadcast)
      const sm2d=c.match(/^send_message\(["'](.+?)["'],\s*([\d.]+)\s*,\s*(\{.*\})\s*\)$/);
      if (sm2d){let d={};try{d=JSON.parse(sm2d[3].replace(/([{,]\s*)(\w+)\s*:/g,'$1"$2":'));}catch{}simConfig.messages.push({sat:'*',event:sm2d[1],time:parseFloat(sm2d[2]),data:d});continue;}

      // ── ManeuverTo "SatName": ──
      // ManeuverTo "Alpha":
      //   to_alt = 600
      //   to_inc = 55
      //   note = "raise and incline"
      const manM = t.match(/^ManeuverTo\s+["'](.+?)["']\s*:?$/i);
      if (manM) {
        flush();
        const mv = { sat: manM[1], toAlt: null, toInc: null, fromAlt: null, fromInc: null, note: '' };
        maneuvers.push(mv);
        ctx = { type: 'maneuver', ref: mv };
        continue;
      }

      // ManeuverTo property lines
      if (ctx && ctx.type === 'maneuver') {
        const toAlt  = c.match(/^to_alt\s*[=:]\s*([\d.]+)/);   if(toAlt)  {ctx.ref.toAlt   = parseFloat(toAlt[1]);  continue;}
        const toInc  = c.match(/^to_inc\s*[=:]\s*([\d.]+)/);   if(toInc)  {ctx.ref.toInc   = parseFloat(toInc[1]);  continue;}
        const frAlt  = c.match(/^from_alt\s*[=:]\s*([\d.]+)/); if(frAlt)  {ctx.ref.fromAlt = parseFloat(frAlt[1]);  continue;}
        const frInc  = c.match(/^from_inc\s*[=:]\s*([\d.]+)/); if(frInc)  {ctx.ref.fromInc = parseFloat(frInc[1]);  continue;}
        const note   = c.match(/^note\s*[=:]\s*["']?(.+?)["']?\s*$/); if(note) {ctx.ref.note = note[1]; continue;}
        // Any non-indented line ends the maneuver block
        if (!raw.match(/^\s+/)&&raw.trim()) { ctx=null; i--; continue; }
        continue;
      }

      // New Satellite "Name":
      const satM=t.match(/^New\s+Satellite\s+["'](.+?)["']\s*:?$/i);
      if (satM){flush();const s={name:satM[1],altitude:400,inclination:51.6,raan:0};satellites.push(s);ctx={type:'satellite',ref:s};continue;}

      // Satellite properties
      if (ctx&&ctx.type==='satellite'){
        const altM=c.match(/^altitude\s*:\s*([\d.]+)/);   if(altM) {ctx.ref.altitude   =parseFloat(altM[1]);continue;}
        const incM=c.match(/^inclination\s*:\s*([\d.]+)/);if(incM) {ctx.ref.inclination=parseFloat(incM[1]);continue;}
        const raanM=c.match(/^raan\s*:\s*([\d.]+)/);      if(raanM){ctx.ref.raan       =parseFloat(raanM[1]);continue;}
        // SensorCone { half_angle: 30 }
        const scStart=c.match(/^SensorCone\s*\{?$/i);
        if(scStart){ctx.inSensorCone=true;if(!ctx.ref.sensorCone)ctx.ref.sensorCone={halfAngle:30,color:null};continue;}
        if(ctx.inSensorCone){
          const haM=c.match(/^half_angle\s*[:=]\s*([\d.]+)/i); if(haM){ctx.ref.sensorCone.halfAngle=parseFloat(haM[1]);continue;}
          const clM=c.match(/^color\s*[:=]\s*['"]?([#\w]+)['"]?/i); if(clM){ctx.ref.sensorCone.color=clM[1];continue;}
          if(c==='}'){ctx.inSensorCone=false;continue;}
        }
      }

      // Create new object
      const obj=t.match(/^Create\s+new\s+object\s*->\s*(\w+)\s*:?$/i);
      if (obj){flush();ctx={name:obj[1],type:'object'};if(!objects[obj[1]])objects[obj[1]]={methods:{}};continue;}

      // New Module
      const mod=t.match(/^New\s+Module\s+(\w+)\s*:?$/i);
      if (mod){flush();ctx={name:mod[1],type:'module'};if(!modules[mod[1]])modules[mod[1]]={methods:{}};continue;}

      // add_event
      const ev=t.match(/^add_event\(["'](\w+)["'],\s*(.+)\)$/);
      if (ev&&ctx&&ctx.type!=='satellite'){flush();method=`__event__${ev[1]}`;body=[`// params: ${ev[2]}`];continue;}

      // Method definition
      const mdef=t.match(/^(\w+)\(([^)]*)\)\s*:?$/);
      if (mdef&&ctx&&ctx.type==='module'&&!t.includes('self.')&&!t.includes('=')&&!t.includes('+')&&!t.includes('-')){
        flush();method=mdef[1];body=[`// params: ${mdef[2]}`];continue;
      }

      if (ctx&&method&&ctx.type!=='satellite') body.push(raw);
    }
    flush();
  }

  parseFile(entry);
  if (satellites.length===0) satellites.push({name:'SAT-1',altitude:400,inclination:51.6,raan:0});

  return { objects, modules, simConfig, satellites, maneuvers, resolvedFiles:[...resolved] };
}