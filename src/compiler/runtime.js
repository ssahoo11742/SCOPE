import { GM, RE, DEG, YR } from '../constants.js';

// ── Integrator ──
function derivatives(pos, vel, cfg) {
  const [x, y, z] = pos;
  const r = Math.sqrt(x*x + y*y + z*z);
  if (r < RE) return [[0,0,0],[0,0,0]];
  const r3 = r*r*r, r5 = r3*r*r;
  let ax = -GM*x/r3, ay = -GM*y/r3, az = -GM*z/r3;
  if (cfg.j2) {
    const J2 = 1.08263e-3, k = 1.5*J2*GM*RE*RE/r5, zr2 = 5*z*z/(r*r);
    ax += k*x*(zr2-1); ay += k*y*(zr2-1); az += k*z*(zr2-3);
  }
  if (cfg.drag) {
    const alt = r - RE;
    if (alt < 1000) {
      const H    = alt<200?8.5:alt<400?7.5:alt<600?8.0:alt<800?9.0:10.0;
      const rho0 = alt<200?1.225e-3:alt<400?5e-7:alt<600?1e-8:alt<800?2e-10:5e-12;
      const base = alt<200?0:alt<400?200:alt<600?400:alt<800?600:800;
      const rho  = rho0 * Math.exp(-(alt-base)/H);
      const v = Math.sqrt(vel[0]**2+vel[1]**2+vel[2]**2);
      const D = -0.5*rho*2.2*(0.01/500)*v;
      ax+=D*vel[0]; ay+=D*vel[1]; az+=D*vel[2];
    }
  }
  return [vel, [ax, ay, az]];
}

function rk4Step(pos, vel, dt, cfg) {
  const add3 = (a,b,s=1) => [a[0]+b[0]*s, a[1]+b[1]*s, a[2]+b[2]*s];
  const [dp1,dv1] = derivatives(pos,vel,cfg);
  const [dp2,dv2] = derivatives(add3(pos,dp1,dt/2),add3(vel,dv1,dt/2),cfg);
  const [dp3,dv3] = derivatives(add3(pos,dp2,dt/2),add3(vel,dv2,dt/2),cfg);
  const [dp4,dv4] = derivatives(add3(pos,dp3,dt),  add3(vel,dv3,dt),  cfg);
  return [
    pos.map((_,i)=>pos[i]+(dp1[i]+2*dp2[i]+2*dp3[i]+dp4[i])*dt/6),
    vel.map((_,i)=>vel[i]+(dv1[i]+2*dv2[i]+2*dv3[i]+dv4[i])*dt/6),
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// ECLIPSE DETECTION
// Cylindrical shadow model — satellite is in eclipse when it's behind
// Earth's shadow cylinder (penumbra ignored for simplicity)
// Returns true if satellite is in Earth's shadow (no sunlight)
// Sun direction: fixed along +X axis (simplified — no seasonal variation)
// ─────────────────────────────────────────────────────────────────────────────
const SUN_DIR = [1, 0, 0]; // unit vector toward Sun

function isInEclipse(x, y, z) {
  // Project position onto Sun direction
  const dot = x*SUN_DIR[0] + y*SUN_DIR[1] + z*SUN_DIR[2];
  if (dot > 0) return false; // on sunlit side
  // Perpendicular distance from shadow axis
  const perpSq = (x - dot*SUN_DIR[0])**2 + (y - dot*SUN_DIR[1])**2 + (z - dot*SUN_DIR[2])**2;
  return perpSq < RE * RE;
}

// ─────────────────────────────────────────────────────────────────────────────
// MANEUVER PLANNING — Hohmann + plane change
// Given current orbit and target orbit, compute Δv sequence
// ─────────────────────────────────────────────────────────────────────────────
function planManeuver(sat, maneuver) {
  const r1 = RE + (maneuver.fromAlt ?? sat.altitude);
  const r2 = RE + maneuver.toAlt;
  const i1 = maneuver.fromInc ?? sat.inclination;
  const i2 = maneuver.toInc  ?? sat.inclination;
  const incChangeDeg = Math.abs(i2 - i1);
  const incChangeRad = incChangeDeg * DEG;

  const v1    = Math.sqrt(GM / r1);                         // circular velocity at r1
  const v2    = Math.sqrt(GM / r2);                         // circular velocity at r2
  const vt1   = Math.sqrt(GM * 2*r2 / (r1*(r1+r2)));       // transfer speed at periapsis
  const vt2   = Math.sqrt(GM * 2*r1 / (r2*(r1+r2)));       // transfer speed at apoapsis

  // Combine plane change with second burn for efficiency (if inc change needed)
  const dv1   = Math.abs(vt1 - v1);
  const dv2   = incChangeRad > 0
    ? Math.sqrt(v2**2 + vt2**2 - 2*v2*vt2*Math.cos(incChangeRad))
    : Math.abs(v2 - vt2);

  const transferPeriod = Math.PI * Math.sqrt((r1+r2)**3 / (8*GM)); // seconds, half ellipse
  const transferYears  = transferPeriod / YR;

  const burns = [
    { label: 'Burn 1 — raise apoapsis',         dv: dv1, note: `+${(r2-r1).toFixed(0)} km altitude change` },
    { label: `Burn 2 — circularise${incChangeDeg>0.01?` + ${incChangeDeg.toFixed(2)}° plane change`:''}`, dv: dv2, note: `at new altitude ${maneuver.toAlt} km` },
  ];

  return {
    sat:      maneuver.sat,
    fromAlt:  maneuver.fromAlt ?? sat.altitude,
    toAlt:    maneuver.toAlt,
    fromInc:  i1,
    toInc:    i2,
    totalDv:  dv1 + dv2,
    transferTime: transferYears,
    burns,
    fuelEstimate: (dv1 + dv2) * 20, // same fuel model as thruster
    feasible: (dv1 + dv2) * 20 < 100,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CONJUNCTION DETECTION
// Scans all satellite pairs every N frames, records closest approaches
// ─────────────────────────────────────────────────────────────────────────────
function detectConjunctions(histories, satNames, thresholdKm = 50) {
  const conjunctions = [];
  if (satNames.length < 2) return conjunctions;

  const frameCount = histories[0]?.length || 0;
  // Track per-pair state
  const pairState = {};
  for (let a = 0; a < satNames.length; a++) {
    for (let b = a+1; b < satNames.length; b++) {
      pairState[`${a}-${b}`] = { inConjunction: false, minDist: Infinity, minFrame: 0 };
    }
  }

  for (let fi = 0; fi < frameCount; fi++) {
    for (let a = 0; a < satNames.length; a++) {
      for (let b = a+1; b < satNames.length; b++) {
        const fa = histories[a]?.[fi], fb = histories[b]?.[fi];
        if (!fa || !fb) continue;
        const dx = fa.x-fb.x, dy = fa.y-fb.y, dz = fa.z-fb.z;
        const dist = Math.sqrt(dx*dx+dy*dy+dz*dz);
        const key  = `${a}-${b}`;
        const ps   = pairState[key];

        if (dist < thresholdKm) {
          if (!ps.inConjunction) { ps.inConjunction = true; ps.minDist = dist; ps.minFrame = fi; }
          else if (dist < ps.minDist) { ps.minDist = dist; ps.minFrame = fi; }
        } else if (ps.inConjunction) {
          ps.inConjunction = false;
          const f = histories[a][ps.minFrame];
          conjunctions.push({
            satA: satNames[a], satB: satNames[b],
            time: f.time,
            minDist: ps.minDist,
            risk: ps.minDist < 1 ? 'CRITICAL' : ps.minDist < 10 ? 'HIGH' : ps.minDist < 25 ? 'MEDIUM' : 'LOW',
          });
          ps.minDist = Infinity;
        }
      }
    }
  }

  // Close any still-open conjunctions at end of sim
  for (let a = 0; a < satNames.length; a++) {
    for (let b = a+1; b < satNames.length; b++) {
      const key = `${a}-${b}`;
      const ps  = pairState[key];
      if (ps.inConjunction && histories[a]?.length) {
        const f = histories[a][ps.minFrame];
        conjunctions.push({
          satA: satNames[a], satB: satNames[b],
          time: f.time, minDist: ps.minDist,
          risk: ps.minDist < 1 ? 'CRITICAL' : ps.minDist < 10 ? 'HIGH' : ps.minDist < 25 ? 'MEDIUM' : 'LOW',
        });
      }
    }
  }

  return conjunctions.sort((a,b) => a.minDist - b.minDist);
}

// ─────────────────────────────────────────────────────────────────────────────
// STDLIB
// ─────────────────────────────────────────────────────────────────────────────
const STDLIB = {
  range(start,stop,step=1){if(stop===undefined){stop=start;start=0;}const out=[];if(step>0)for(let i=start;i<stop;i+=step)out.push(i);else for(let i=start;i>stop;i+=step)out.push(i);return out;},
  len:(x)=>x==null?0:typeof x==='string'?x.length:Array.isArray(x)?x.length:Object.keys(x).length,
  list:(x)=>Array.isArray(x)?[...x]:[...(x??[])],
  sorted:(arr,key,reverse=false)=>{const c=[...arr];c.sort(key?(a,b)=>key(a)-key(b):(a,b)=>a<b?-1:a>b?1:0);if(reverse)c.reverse();return c;},
  reversed:(arr)=>[...arr].reverse(),
  enumerate:(arr)=>arr.map((v,i)=>[i,v]),
  zip:(...arrs)=>{const m=Math.min(...arrs.map(a=>a.length));return Array.from({length:m},(_,i)=>arrs.map(a=>a[i]));},
  map:(fn,arr)=>arr.map(fn),filter:(fn,arr)=>arr.filter(fn),
  reduce:(fn,arr,init)=>init!==undefined?arr.reduce(fn,init):arr.reduce(fn),
  any:(arr)=>arr.some(Boolean),all:(arr)=>arr.every(Boolean),
  sum:(arr)=>arr.reduce((a,b)=>a+b,0),
  min:(...a)=>a.length===1&&Array.isArray(a[0])?Math.min(...a[0]):Math.min(...a),
  max:(...a)=>a.length===1&&Array.isArray(a[0])?Math.max(...a[0]):Math.max(...a),
  abs:Math.abs,round:(x,n=0)=>+x.toFixed(n),floor:Math.floor,ceil:Math.ceil,
  clamp:(x,lo,hi)=>Math.max(lo,Math.min(hi,x)),sign:Math.sign,
  sqrt:Math.sqrt,pow:Math.pow,exp:Math.exp,
  log:(x,base)=>base!==undefined?Math.log(x)/Math.log(base):Math.log(x),
  log2:Math.log2,log10:Math.log10,
  sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,
  hypot:Math.hypot,degrees:(r)=>r*180/Math.PI,radians:(d)=>d*Math.PI/180,
  pi:Math.PI,e:Math.E,tau:Math.PI*2,inf:Infinity,nan:NaN,isfinite:isFinite,isnan:isNaN,
  mean:(arr)=>arr.reduce((a,b)=>a+b,0)/arr.length,
  median:(arr)=>{const s=[...arr].sort((a,b)=>a-b);const m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;},
  variance:(arr)=>{const m=arr.reduce((a,b)=>a+b,0)/arr.length;return arr.reduce((s,x)=>s+(x-m)**2,0)/arr.length;},
  stdev:(arr)=>{const m=arr.reduce((a,b)=>a+b,0)/arr.length;return Math.sqrt(arr.reduce((s,x)=>s+(x-m)**2,0)/arr.length);},
  cumsum:(arr)=>{let s=0;return arr.map(x=>(s+=x,s));},
  diff:(arr)=>arr.slice(1).map((x,i)=>x-arr[i]),
  linspace:(start,stop,n=50)=>Array.from({length:n},(_,i)=>start+(stop-start)*i/(n-1)),
  arange:(start,stop,step=1)=>{const out=[];for(let x=start;x<stop;x+=step)out.push(+x.toFixed(10));return out;},
  random:{
    random:()=>Math.random(),randint:(lo,hi)=>Math.floor(Math.random()*(hi-lo+1))+lo,
    uniform:(lo,hi)=>Math.random()*(hi-lo)+lo,
    choice:(arr)=>arr[Math.floor(Math.random()*arr.length)],
    choices:(arr,k=1)=>Array.from({length:k},()=>arr[Math.floor(Math.random()*arr.length)]),
    sample:(arr,k)=>{const c=[...arr];const o=[];for(let i=0;i<k&&c.length;i++){const j=Math.floor(Math.random()*c.length);o.push(c.splice(j,1)[0]);}return o;},
    shuffle:(arr)=>{const c=[...arr];for(let i=c.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[c[i],c[j]]=[c[j],c[i]];}return c;},
    gauss:(mu=0,sigma=1)=>{const u=1-Math.random(),v=Math.random();return mu+sigma*Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);},
    seed:()=>{},
  },
  str:(x)=>String(x),int:(x)=>parseInt(x,10),float:(x)=>parseFloat(x),bool:(x)=>Boolean(x),
  repr:(x)=>JSON.stringify(x),format:(tpl,...args)=>tpl.replace(/\{(\d*)\}/g,(_,i)=>args[i===''?0:+i]??''),
  split:(s,sep=' ')=>s.split(sep),join:(sep,arr)=>arr.join(sep),strip:(s)=>s.trim(),
  upper:(s)=>s.toUpperCase(),lower:(s)=>s.toLowerCase(),
  startswith:(s,p)=>s.startsWith(p),endswith:(s,p)=>s.endsWith(p),
  includes:(s,sub)=>s.includes(sub),replace:(s,a,b)=>s.replaceAll(a,b),
  count:(s,sub)=>s.split(sub).length-1,zfill:(s,n)=>String(s).padStart(n,'0'),
  dict:(entries)=>Object.fromEntries(entries??[]),keys:(o)=>Object.keys(o),
  values:(o)=>Object.values(o),items:(o)=>Object.entries(o),
  get:(o,k,def)=>(k in o?o[k]:def),haskey:(o,k)=>k in o,
  update:(o,patch)=>Object.assign(o,patch),
  copy:(o)=>Array.isArray(o)?[...o]:{...o},
  deepcopy:(o)=>JSON.parse(JSON.stringify(o)),
  isinstance:(x,t)=>{if(t==='list'||t===Array)return Array.isArray(x);if(t==='dict'||t===Object)return typeof x==='object'&&!Array.isArray(x)&&x!==null;if(t==='str'||t===String)return typeof x==='string';if(t==='int'||t==='float'||t===Number)return typeof x==='number';return x instanceof t;},
  type:(x)=>Array.isArray(x)?'list':x===null?'NoneType':typeof x==='object'?'dict':typeof x,
  partial:(fn,...bound)=>(...args)=>fn(...bound,...args),
  identity:(x)=>x,noop:()=>{},
  zeros:(r,c)=>Array.from({length:r},()=>new Array(c).fill(0)),
  ones:(r,c)=>Array.from({length:r},()=>new Array(c).fill(1)),
  eye:(n)=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0)),
  transpose:(m)=>m[0].map((_,i)=>m.map(row=>row[i])),
  dot:(a,b)=>Array.isArray(a[0])?a.map(row=>b[0].map((_,j)=>row.reduce((s,x,k)=>s+x*b[k][j],0))):a.reduce((s,x,i)=>s+x*b[i],0),
  norm:(v)=>Math.sqrt(v.reduce((s,x)=>s+x*x,0)),
  cross3:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  normalize:(v)=>{const n=Math.sqrt(v.reduce((s,x)=>s+x*x,0))||1;return v.map(x=>x/n);},
  orbital_period:(alt)=>2*Math.PI*Math.sqrt((RE+alt)**3/GM),
  orbital_velocity:(alt)=>Math.sqrt(GM/(RE+alt)),
  escape_velocity:(alt)=>Math.sqrt(2*GM/(RE+alt)),
  hohmann_dv:(r1,r2)=>{const dv1=Math.sqrt(GM/r1)*(Math.sqrt(2*r2/(r1+r2))-1);const dv2=Math.sqrt(GM/r2)*(1-Math.sqrt(2*r1/(r1+r2)));return{dv1,dv2,total:Math.abs(dv1)+Math.abs(dv2)};},
};

// ─────────────────────────────────────────────────────────────────────────────
// RUNTIME
// ─────────────────────────────────────────────────────────────────────────────

function autoCloseBlocks(code) {
  const lines = code.split('\n'); const out = []; let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const opens=(l.match(/\{/g)||[]).length, closes=(l.match(/\}/g)||[]).length;
    out.push(l); depth+=opens-closes;
    if (depth>0 && i<lines.length-1) {
      const ci=(l.match(/^(\s*)/)||['',''])[1].length;
      const ni=(lines[i+1].match(/^(\s*)/)||['',''])[1].length;
      if(ni<=ci-2){out.push('}');depth--;}
    }
  }
  while(depth>0){out.push('}');depth--;}
  return out.join('\n');
}

export function createRuntime(ast) {
  const logs = [];

  function initSatState(sat) {
    const r=RE+sat.altitude, v=Math.sqrt(GM/r);
    const inc=sat.inclination*DEG, raan=sat.raan*DEG;
    const cosR=Math.cos(raan),sinR=Math.sin(raan),cosI=Math.cos(inc),sinI=Math.sin(inc);
    return {
      name:sat.name, x:r*cosR, y:r*sinR, z:0,
      vx:-v*sinR*cosI, vy:v*cosR*cosI, vz:v*sinI,
      pitch:0, yaw:0, roll:0,
      time:0, fuel:100, power:100, temperature:20,
      sunlit:1, charge:100,
    };
  }

  const satStates       = ast.satellites.map(initSatState);
  const histories       = ast.satellites.map(()=>[]);
  const allModuleStates = ast.satellites.map(()=>{
    const ms={};
    for(const[name]of Object.entries(ast.modules))
      ms[name]={angle:{pitch:0,yaw:0,roll:0},v:{x:0,y:0,z:0},speed:0,rpm:0,temp:0,fuel:100,charge:100,burn_count:0};
    return ms;
  });

  // ── Compute maneuver plans upfront ──
  const maneuverPlans = (ast.maneuvers||[]).map(m => {
    const sat = ast.satellites.find(s=>s.name===m.sat);
    if (!sat) return null;
    return planManeuver(sat, m);
  }).filter(Boolean);

  // ── DSL Transpiler: Python-style → JS ──────────────────────────────────────
  // Handles:
  //   for x in arr:          → for (const x of arr) {
  //   for i in range(n):     → for (let i = 0; i < n; i++) {   (optimised)
  //   for i, v in enumerate(arr):  → for loop with [i,v] destructure
  //   while cond:            → while (cond) {
  //   else:                  → } else {
  //   elif cond:             → } else if (cond) {
  //   emit("event", value)   → __emit__("event", value)
  // Also handles `var x = ...` → `let x = ...` and bare `x = ...` → `let x = ...` for first use
  function transpileDSL(src) {
    const lines = src.split('\n');
    const out   = [];
    const declared = new Set(['self','packet','Math','console']); // don't re-declare

    for (let i = 0; i < lines.length; i++) {
      const raw  = lines[i];
      const trim = raw.trimEnd();
      const ind  = raw.match(/^(\s*)/)[1]; // leading whitespace

      // Skip comment / blank
      if (!trim || trim.trimStart().startsWith('#') || trim.trimStart().startsWith('//')) {
        out.push(raw); continue;
      }

      // ── for i in range(n): ──
      const forRange1 = trim.match(/^(\s*)for\s+(\w+)\s+in\s+range\(([^)]+)\)\s*:?\s*$/);
      if (forRange1) {
        const [,sp,v,args] = forRange1;
        const parts = args.split(',').map(s=>s.trim());
        let start='0', stop=parts[0], step='1';
        if (parts.length===2) { start=parts[0]; stop=parts[1]; }
        if (parts.length===3) { start=parts[0]; stop=parts[1]; step=parts[2]; }
        out.push(`${sp}for (let ${v} = ${start}; ${v} < ${stop}; ${v} += ${step}) {`);
        declared.add(v); continue;
      }

      // ── for i, v in enumerate(arr): ──
      const forEnum = trim.match(/^(\s*)for\s+(\w+)\s*,\s*(\w+)\s+in\s+enumerate\(([^)]+)\)\s*:?\s*$/);
      if (forEnum) {
        const [,sp,iv,vv,arr] = forEnum;
        out.push(`${sp}for (let ${iv} = 0; ${iv} < (${arr}).length; ${iv}++) { const ${vv} = (${arr})[${iv}];`);
        declared.add(iv); declared.add(vv); continue;
      }

      // ── for x in arr: ──
      const forIn = trim.match(/^(\s*)for\s+(\w+)\s+in\s+(.+?)\s*:?\s*$/);
      if (forIn) {
        const [,sp,v,arr] = forIn;
        out.push(`${sp}for (const ${v} of (${arr})) {`);
        declared.add(v); continue;
      }

      // ── while cond: ──
      const whileM = trim.match(/^(\s*)while\s+(.+?)\s*:\s*$/);
      if (whileM) {
        // Safety: add iteration guard to prevent infinite loops
        out.push(`${whileM[1]}let __wg__${i}=0; while (${whileM[2]}) { if(++__wg__${i}>100000)break;`);
        continue;
      }

      // ── elif cond: ──
      const elifM = trim.match(/^(\s*)elif\s+(.+?)\s*:\s*$/);
      if (elifM) { out.push(`${elifM[1]}} else if (${elifM[2]}) {`); continue; }

      // ── else: ──
      const elseM = trim.match(/^(\s*)else\s*:\s*$/);
      if (elseM) { out.push(`${elseM[1]}} else {`); continue; }

      // ── if cond: ──
      const ifM = trim.match(/^(\s*)if\s+(.+?)\s*:\s*$/);
      if (ifM) { out.push(`${ifM[1]}if (${ifM[2]}) {`); continue; }

      // ── emit("event", value) ──
      const emitM = trim.match(/^(\s*)emit\s*\(\s*(.+)\s*\)\s*$/);
      if (emitM) { out.push(`${emitM[1]}__emit__(${emitM[2]});`); continue; }

      // ── return value ──
      const retM = trim.match(/^(\s*)return\s+(.*?)\s*$/);
      if (retM) { out.push(`${retM[1]}return ${retM[2]};`); continue; }

      // ── let x = ... → keep as-is ──
      const letM = trim.match(/^(\s*)let\s+(\w+)\s*=/);
      if (letM) { declared.add(letM[2]); out.push(raw); continue; }

      // ── bare assignment: x = ... (first occurrence → let x = ...) ──
      const bareAssign = trim.match(/^(\s*)(\w+)\s*([\+\-\*\/]?=)\s*(.+)$/);
      if (bareAssign) {
        const [,sp,name,op,rhs] = bareAssign;
        const isSelf = name === '__mod__' || name.startsWith('__');
        if (op === '=' && !declared.has(name) && !isSelf && /^[a-z_]\w*$/.test(name)) {
          declared.add(name);
          out.push(`${sp}let ${name} ${op} ${rhs}`);
        } else {
          out.push(raw);
        }
        continue;
      }

      out.push(raw);
    }
    return out.join('\n');
  }

  function executeBody(bodyStr, localVars, extraCtx, satIdx) {
    let code = bodyStr;
    code=code.replace(/Sync\s*\{([^}]*)\}/gs,'$1');
    code=code.replace(/self\.angle\[["'](\w+)["']\]\s*\+=/g,`__mod__.angle["$1"] +=`);
    code=code.replace(/self\.angle\[["'](\w+)["']\]/g,      `__mod__.angle["$1"]`);
    code=code.replace(/self\.v\[["']?(\w+)["']?\]\s*\+=/g,  `__mod__.v["$1"] +=`);
    code=code.replace(/self\.v\[["']?(\w+)["']?\]\s*-=/g,   `__mod__.v["$1"] -=`);
    code=code.replace(/self\.v\[["']?(\w+)["']?\]/g,        `__mod__.v["$1"]`);
    code=code.replace(/self\.(\w+)\s*=/g,  `__mod__.$1 =`);
    code=code.replace(/self\.(\w+)\s*\+=/g,`__mod__.$1 +=`);
    code=code.replace(/self\.(\w+)\s*-=/g, `__mod__.$1 -=`);
    code=code.replace(/self\.(\w+)/g,      `__mod__.$1`);

    // ── DSL transpilation (for/while/elif/else/emit/return) ──
    code = transpileDSL(code);

    code=autoCloseBlocks(code);

    for(const modName of Object.keys(ast.modules)){
      code=code.replace(new RegExp(`${modName}\\.(\\w+)\\(([^)]*?)\\)`,'g'),
        (_,meth,args)=>`__callModule__("${modName}","${meth}",[${args}])`);
    }

    // Strip blank / comment-only lines for the function body
    const bodyLines = code.split('\n').filter(l => {
      const t = l.trim();
      return t && !t.startsWith('//') && !t.startsWith('#');
    });
    if(!bodyLines.length) return;

    const safeP=Object.keys(localVars).filter(k=>k&&/^\w+$/.test(k)&&k!=='packet');

    // ── Build emit handler for this execution ──
    // emit("eventName", data) fires the event back into the satellite's handler
    const emitHandler = (event, data) => {
      logs.push(`[${(satStates[satIdx]?.time||0).toFixed(3)}y][${satStates[satIdx]?.name}] 📡 emit("${event}")`);
      handleMessage(satStates[satIdx]?.name, event, data ?? {}, satIdx);
    };

    try {
      const fn=new Function(
        '__sat__','__mod__','__callModule__','Math','console','packet','__lib__','__emit__',
        ...safeP,
        `const {${Object.keys(STDLIB).join(',')}} = __lib__;\n` + bodyLines.join('\n')
      );
      fn(
        satStates[satIdx]||{}, extraCtx.__mod__||{},
        extraCtx.__callModule__||(()=>{}),
        Math, console,
        localVars.packet||{}, STDLIB, emitHandler,
        ...safeP.map(k=>localVars[k])
      );
    } catch(e) {
      logs.push(`[ERR ${(satStates[satIdx]?.time||0).toFixed(3)}y] ${e.message} | ${bodyLines[0]}`);
    }
  }

  function callModule(modName, method, args, satIdx) {
    const mod=ast.modules[modName];
    if(!mod){logs.push(`WARN: Module ${modName} not found`);return;}
    const modState=allModuleStates[satIdx]?.[modName];
    if(!modState) return;
    const methodBody=mod.methods[method];
    if(!methodBody){logs.push(`WARN: ${modName}.${method} not found`);return;}
    const preAngle={...modState.angle},preV={...modState.v};
    modState.angle={pitch:0,yaw:0,roll:0}; modState.v={x:0,y:0,z:0};
    const sigLine=methodBody.split('\n')[0];
    const pm=sigLine.match(/params:\s*(.+)/);
    const pnames=pm?pm[1].split(',').map(p=>p.trim()).filter(Boolean):[];
    const lv={};pnames.forEach((p,i)=>{lv[p]=args[i];});
    executeBody(methodBody,lv,{__mod__:modState,__callModule__:(mn,mt,a)=>callModule(mn,mt,a,satIdx)},satIdx);
    const st=satStates[satIdx];
    const{pitch:dP,yaw:dY,roll:dR}=modState.angle;
    const{x:dVx,y:dVy,z:dVz}=modState.v;
    if(isFinite(dP))st.pitch+=dP;if(isFinite(dY))st.yaw+=dY;if(isFinite(dR))st.roll+=dR;
    if(isFinite(dVx))st.vx+=dVx;if(isFinite(dVy))st.vy+=dVy;if(isFinite(dVz))st.vz+=dVz;
    st.fuel=Math.max(0,st.fuel-(Math.abs(dVx||0)+Math.abs(dVy||0)+Math.abs(dVz||0))*10);
    logs.push(`[${st.time.toFixed(3)}y][${st.name}] ${modName}.${method}(${args.map(a=>JSON.stringify(a)).join(',')}) Δyaw=${(dY||0).toFixed(4)} Δvx=${(dVx||0).toFixed(4)}`);
    modState.angle=preAngle; modState.v=preV;
  }

  function handleMessage(satName, event, data, satIdx) {
    for(const[,obj]of Object.entries(ast.objects)){
      const em=obj.methods[`__event__${event}`];
      if(em){
        logs.push(`[${satStates[satIdx].time.toFixed(3)}y][${satName}] MSG: "${event}"`);
        executeBody(em,{packet:data},{__mod__:{},__callModule__:(mn,mt,a)=>callModule(mn,mt,a,satIdx)},satIdx);
      }
    }
  }

  function simulate() {
    const{duration,messages,drag,j2}=ast.simConfig;
    const YR_MIN=duration*365.25*24*60;
    const STEPS=Math.min(Math.round(YR_MIN/10),12000);
    const dt=duration/STEPS;
    const cfg={drag,j2};
    const sorted=[...messages].sort((a,b)=>a.time-b.time);

    // Eclipse transition tracking per sat
    const eclipseState = satStates.map(()=>({wasEclipse:false}));

    for(let step=0;step<=STEPS;step++){
      const t=step*dt;

      // Fire scheduled messages
      for(const msg of sorted){
        if(Math.abs(msg.time-t)<dt/2&&!msg._fired){
          msg._fired=true;
          const targets=msg.sat==='*'
            ?ast.satellites.map((_,i)=>i)
            :ast.satellites.map((s,i)=>s.name===msg.sat?i:-1).filter(i=>i>=0);
          targets.forEach(si=>handleMessage(ast.satellites[si].name,msg.event,msg.data,si));
        }
      }

      // Advance each satellite
      satStates.forEach((st,si)=>{
        if(!isFinite(st.x)) return;
        st.time=t;

        // ── Eclipse detection ──
        const eclipse = isInEclipse(st.x, st.y, st.z);
        st.sunlit = eclipse ? 0 : 1;

        // ── Power system — charge in sun, drain in eclipse ──
        if (eclipse) {
          st.charge = Math.max(0, st.charge - 0.08);   // drain ~8% per orbit-fraction
          if (!eclipseState[si].wasEclipse) {
            logs.push(`[${t.toFixed(3)}y][${st.name}] 🌑 ECLIPSE BEGIN — charge ${st.charge.toFixed(1)}%`);
            eclipseState[si].wasEclipse = true;
          }
        } else {
          st.charge = Math.min(100, st.charge + 0.12); // recharge in sunlight
          if (eclipseState[si].wasEclipse) {
            logs.push(`[${t.toFixed(3)}y][${st.name}] ☀ SUNLIGHT RESTORED — charge ${st.charge.toFixed(1)}%`);
            eclipseState[si].wasEclipse = false;
          }
        }

        // Low power warning
        if (st.charge < 10 && step % 100 === 0)
          logs.push(`[${t.toFixed(3)}y][${st.name}] ⚠ LOW POWER: ${st.charge.toFixed(1)}%`);

        // RK4 integration
        const totalSec=dt*YR;
        const nSub=Math.max(1,Math.round(totalSec/30));
        const actualDt=totalSec/nSub;
        let pos=[st.x,st.y,st.z],vel=[st.vx,st.vy,st.vz];
        for(let s=0;s<nSub;s++){
          if(!isFinite(pos[0])) break;
          [pos,vel]=rk4Step(pos,vel,actualDt,cfg);
        }
        [st.x,st.y,st.z]=pos;[st.vx,st.vy,st.vz]=vel;
        st.pitch+=0.0005*Math.sin(t*3+si);
        st.temperature=20+15*Math.sin(t*2*Math.PI*15+si);
        const r=Math.sqrt(st.x**2+st.y**2+st.z**2);
        histories[si].push({
          time:t, x:st.x, y:st.y, z:st.z,
          vx:st.vx, vy:st.vy, vz:st.vz,
          pitch:st.pitch, yaw:st.yaw, roll:st.roll,
          fuel:st.fuel, power:st.power, temperature:st.temperature,
          charge:st.charge, sunlit:st.sunlit,
          r, alt:r-RE,
          lat:Math.asin(st.z/r)/DEG,
          lon:(Math.atan2(st.y,st.x)/DEG+t*YR*360/86164)%360-180,
        });
      });
    }

    // Post-sim: conjunction detection
    const conjunctions = detectConjunctions(histories, ast.satellites.map(s=>s.name));
    conjunctions.forEach(c => {
      const riskIcon = c.risk==='CRITICAL'?'🔴':c.risk==='HIGH'?'🟠':c.risk==='MEDIUM'?'🟡':'🟢';
      logs.push(`[CONJUNCTION ${riskIcon}] ${c.satA} ↔ ${c.satB} | min dist ${c.minDist.toFixed(2)}km @ T=${c.time.toFixed(3)}yr | ${c.risk}`);
    });

    return {
      histories,
      satNames: ast.satellites.map(s=>s.name),
      satellites: ast.satellites,
      logs,
      simConfig: ast.simConfig,
      maneuverPlans,
      conjunctions,
    };
  }

  return { simulate };
}