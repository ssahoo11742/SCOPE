import { useState, useEffect, useRef, useCallback } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────
const GM   = 398600.4418;
const GM_MOON = 4902.8;
const GM_SUN  = 1.327e11;
const RE   = 6371.0;
const MOON_A = 384400;
const AU   = 149597870.7;
const J2   = 1.08263e-3;
const YR   = 365.25*24*3600;
const DEG  = Math.PI/180;
const SAT_COLORS = ['#00ffcc','#ff6644','#ffcc00','#aa66ff','#44aaff','#ff44aa','#44ffaa','#ff8844','#44aaff','#ccff44'];
const GS_COLORS  = ['#ffcc00','#ff88cc','#88ffcc','#ffaa44','#aaccff','#ff6688'];
const LS_KEY = 'satscript_v4_r2';

// ─────────────────────────────────────────────────────────────────────────────
// STDLIB
// ─────────────────────────────────────────────────────────────────────────────
const STDLIB = (()=>{
  const abs=Math.abs,ceil=Math.ceil,floor=Math.floor,round=Math.round;
  const sqrt=Math.sqrt,pow=Math.pow,exp=Math.exp;
  const log=Math.log,log2=Math.log2,log10=Math.log10;
  const sin=Math.sin,cos=Math.cos,tan=Math.tan;
  const asin=Math.asin,acos=Math.acos,atan=Math.atan,atan2=Math.atan2,sign=Math.sign;
  const min=(...a)=>Math.min(...a.flat()),max=(...a)=>Math.max(...a.flat());
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const PI=Math.PI,E=Math.E,TAU=Math.PI*2,INF=Infinity;
  const print=(...a)=>console.log(...a);
  const random=()=>Math.random();
  const randFloat=(lo,hi)=>lo+Math.random()*(hi-lo);
  const randInt=(lo,hi)=>Math.floor(lo+Math.random()*(hi-lo+1));
  const choice=arr=>arr[Math.floor(Math.random()*arr.length)];
  const shuffle=arr=>{ const a=[...arr]; for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]; } return a; };
  const sample=(arr,n)=>shuffle(arr).slice(0,n);
  const range=(start,stop,step=1)=>{ const r=[]; let s=start,e=stop; if(e===undefined){e=s;s=0;} for(let i=s;i<e;i+=step) r.push(i); return r; };
  const linspace=(start,stop,n=50)=>Array.from({length:n},(_,i)=>start+(stop-start)*i/(n-1));
  const zeros=n=>Array(n).fill(0);
  const ones=n=>Array(n).fill(1);
  const sorted=(arr,key)=>{ const a=[...arr]; key?a.sort((x,y)=>key(x)-key(y)):a.sort((x,y)=>x-y); return a; };
  const reversed=arr=>[...arr].reverse();
  const enumerate=arr=>arr.map((v,i)=>[i,v]);
  const zip=(...arrs)=>arrs[0].map((_,i)=>arrs.map(a=>a[i]));
  const flatten=arr=>arr.flat(Infinity);
  const unique=arr=>[...new Set(arr)];
  const len=x=>x==null?0:typeof x==='string'||Array.isArray(x)?x.length:Object.keys(x).length;
  const sum=arr=>arr.reduce((a,b)=>a+b,0);
  const mean=arr=>sum(arr)/arr.length;
  const median=arr=>{ const s=sorted(arr); const m=floor(s.length/2); return s.length%2?s[m]:(s[m-1]+s[m])/2; };
  const variance=arr=>{ const m=mean(arr); return mean(arr.map(x=>(x-m)**2)); };
  const std=arr=>sqrt(variance(arr));
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const norm=a=>sqrt(dot(a,a));
  const normalize=a=>{ const n=norm(a); return n?a.map(v=>v/n):a; };
  const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const cross2=(a,b)=>a[0]*b[1]-a[1]*b[0];
  const int=x=>Math.trunc(Number(x)),float=x=>Number(x),str=x=>String(x),bool=x=>Boolean(x);
  const List=(...a)=>a.length===1&&typeof a[0]==='number'?Array(a[0]).fill(null):[...a];
  const Dict=(o={})=>({...o});
  return { Math,console,log,print,abs,ceil,floor,round,sqrt,pow,exp,log,log2,log10,sin,cos,tan,asin,acos,atan,atan2,sign,min,max,clamp,lerp,PI,E,TAU,INF,random,randFloat,randInt,choice,shuffle,sample,range,linspace,zeros,ones,sorted,reversed,enumerate,zip,flatten,unique,len,sum,mean,median,std,variance,dot,norm,normalize,cross3,cross2,int,float,str,bool,List,Dict,isFinite,isNaN,JSON,Array,Object };
})();

// ─────────────────────────────────────────────────────────────────────────────
// CELESTIAL BODY POSITIONS (simplified circular orbits)
// ─────────────────────────────────────────────────────────────────────────────
function sunPos(tSec){
  const T=tSec/86400/365.25, angle=T*2*Math.PI;
  return [AU*Math.cos(angle),AU*Math.sin(angle),0];
}
function moonPos(tSec){
  const T=tSec/86400/27.322, angle=T*2*Math.PI;
  const inc=5.145*DEG;
  return [MOON_A*Math.cos(angle),MOON_A*Math.cos(inc)*Math.sin(angle),MOON_A*Math.sin(inc)*Math.sin(angle)];
}
function inEclipse(pos,tSec){
  const sp=sunPos(tSec);
  const sr=696000;
  const [px,py,pz]=pos,[sx,sy,sz]=sp;
  const dx=px-sx,dy=py-sy,dz=pz-sz;
  const dl=Math.sqrt(dx*dx+dy*dy+dz*dz);
  const t2=-(px*dx+py*dy+pz*dz)/(dl*dl);
  if(t2<0||t2>1) return false;
  const cx=px+t2*dx,cy=py+t2*dy,cz=pz+t2*dz;
  const d=Math.sqrt(cx*cx+cy*cy+cz*cz);
  return d<RE;
}

// ─────────────────────────────────────────────────────────────────────────────
// PHYSICS – RK4 with J2 + drag + Moon + Sun
// ─────────────────────────────────────────────────────────────────────────────
function derivatives(pos,vel,cfg,tSec){
  const [x,y,z]=pos,r=Math.sqrt(x*x+y*y+z*z);
  if(r<RE) return [vel,[0,0,0]];
  const r3=r*r*r,r5=r3*r*r;
  let ax=-GM*x/r3,ay=-GM*y/r3,az=-GM*z/r3;
  if(cfg.j2){ const k=1.5*J2*GM*RE*RE/r5,zr2=5*z*z/(r*r); ax+=k*x*(zr2-1);ay+=k*y*(zr2-1);az+=k*z*(zr2-3); }
  if(cfg.drag){ const alt=r-RE; if(alt<1000){ const H=alt<400?7.5:alt<600?8.0:10.0; const rho0=alt<400?5e-7:alt<600?1e-8:5e-12; const rho=rho0*Math.exp(-(alt-(alt<400?200:alt<600?400:600))/H); const v=Math.sqrt(vel[0]**2+vel[1]**2+vel[2]**2),D=-0.5*rho*2.2*0.01/500*v; ax+=D*vel[0];ay+=D*vel[1];az+=D*vel[2]; }}
  if(cfg.moon){ const mp=moonPos(tSec); const dx=mp[0]-x,dy=mp[1]-y,dz=mp[2]-z,dr=Math.sqrt(dx*dx+dy*dy+dz*dz); const f=GM_MOON/(dr*dr*dr); ax+=f*dx;ay+=f*dy;az+=f*dz; }
  if(cfg.sun){ const sp=sunPos(tSec); const dx=sp[0]-x,dy=sp[1]-y,dz=sp[2]-z,dr=Math.sqrt(dx*dx+dy*dy+dz*dz); const f=GM_SUN/(dr*dr*dr); ax+=f*dx;ay+=f*dy;az+=f*dz; }
  return [vel,[ax,ay,az]];
}
function rk4Step(pos,vel,dt,cfg,tSec){
  const add3=(a,b,s=1)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s];
  const [dp1,dv1]=derivatives(pos,vel,cfg,tSec);
  const [dp2,dv2]=derivatives(add3(pos,dp1,dt/2),add3(vel,dv1,dt/2),cfg,tSec+dt/2);
  const [dp3,dv3]=derivatives(add3(pos,dp2,dt/2),add3(vel,dv2,dt/2),cfg,tSec+dt/2);
  const [dp4,dv4]=derivatives(add3(pos,dp3,dt),add3(vel,dv3,dt),cfg,tSec+dt);
  return [pos.map((_,i)=>pos[i]+(dp1[i]+2*dp2[i]+2*dp3[i]+dp4[i])*dt/6),vel.map((_,i)=>vel[i]+(dv1[i]+2*dv2[i]+2*dv3[i]+dv4[i])*dt/6)];
}

// ─────────────────────────────────────────────────────────────────────────────
// GROUND STATION LOS
// ─────────────────────────────────────────────────────────────────────────────
function gsECEF(gs,earthRot){ const lat=gs.lat*DEG,lon=(gs.lon*DEG)+earthRot,r=RE+gs.alt; return [r*Math.cos(lat)*Math.cos(lon),r*Math.cos(lat)*Math.sin(lon),r*Math.sin(lat)]; }
function losCheck(satPos,gsPos){ const [sx,sy,sz]=satPos,[gx,gy,gz]=gsPos,dx=sx-gx,dy=sy-gy,dz=sz-gz,range=Math.sqrt(dx*dx+dy*dy+dz*dz); const ux=dx/range,uy=dy/range,uz=dz/range; const gl=Math.sqrt(gx*gx+gy*gy+gz*gz),nx=gx/gl,ny=gy/gl,nz=gz/gl; const sinEl=ux*nx+uy*ny+uz*nz,elevDeg=Math.asin(Math.max(-1,Math.min(1,sinEl)))/DEG; const lat=Math.asin(nz),lon=Math.atan2(ny,nx); const eastX=-Math.sin(lon),eastY=Math.cos(lon),eastZ=0; const northX=-Math.sin(lat)*Math.cos(lon),northY=-Math.sin(lat)*Math.sin(lon),northZ=Math.cos(lat); const e=ux*eastX+uy*eastY+uz*eastZ,n2=ux*northX+uy*northY+uz*northZ,azDeg=((Math.atan2(e,n2)/DEG)+360)%360; return {visible:elevDeg>0,elevDeg,rangeKm:range,azDeg,delayMs:range/299792.458*1000}; }
function satLos(posA,posB){ const dx=posB[0]-posA[0],dy=posB[1]-posA[1],dz=posB[2]-posA[2]; const range=Math.sqrt(dx*dx+dy*dy+dz*dz); const t=-( posA[0]*dx+posA[1]*dy+posA[2]*dz)/(range*range); const cx=posA[0]+t*dx,cy=posA[1]+t*dy,cz=posA[2]+t*dz; const closest=Math.sqrt(cx*cx+cy*cy+cz*cz); return {visible:closest>RE+10,rangeKm:range,delayMs:range/299792.458*1000}; }

// ─────────────────────────────────────────────────────────────────────────────
// LINK BUDGET (Friis)
// ─────────────────────────────────────────────────────────────────────────────
function linkBudget(rangeKm,freqMHz=437,txPowerW=1,txGainDbi=3,rxGainDbi=0){
  const freqHz=freqMHz*1e6,c=2.998e8,lambda=c/freqHz;
  const FSPL=20*Math.log10(rangeKm*1000)+20*Math.log10(freqHz)-20*Math.log10(lambda/(4*Math.PI));
  const rxPower=10*Math.log10(txPowerW*1000)+txGainDbi+rxGainDbi-FSPL; // dBm
  const noiseFloor=-174+10*Math.log10(100e3)+5; // kTB + NF
  const snr=rxPower-noiseFloor;
  const dataRateBps=100e3*Math.log2(1+Math.pow(10,snr/10));
  return {fsplDb:FSPL,rxPowerDbm:rxPower,snrDb:snr,dataRateBps,linkOk:snr>10};
}

// ─────────────────────────────────────────────────────────────────────────────
// HOHMANN TRANSFER PLANNER
// ─────────────────────────────────────────────────────────────────────────────
function planHohmann(r1,r2){
  const a_t=(r1+r2)/2;
  const v1=Math.sqrt(GM/r1),v2=Math.sqrt(GM/r2);
  const vt1=Math.sqrt(GM*(2/r1-1/a_t)),vt2=Math.sqrt(GM*(2/r2-1/a_t));
  const dv1=vt1-v1,dv2=v2-vt2;
  const tof=Math.PI*Math.sqrt(a_t**3/GM);
  return {dv1,dv2,dvTotal:Math.abs(dv1)+Math.abs(dv2),tofSec:tof,tofMin:tof/60,a_t};
}

// ─────────────────────────────────────────────────────────────────────────────
// CW RENDEZVOUS (Clohessy-Wiltshire)
// ─────────────────────────────────────────────────────────────────────────────
function cwPropagate(state,dt,n){
  const [x,y,z,vx,vy,vz]=state,nt=n*dt,snt=Math.sin(nt),cnt=Math.cos(nt);
  return [
    (4-3*cnt)*x+snt/n*vx+2/n*(1-cnt)*vy,
    6*(snt-nt)*x+y-2/n*(1-cnt)*vx+(4*snt-3*nt)/n*vy,
    z*cnt+vz/n*snt,
    3*n*snt*x+vx*cnt+2*vy*snt,
    -6*n*(1-cnt)*x-2*vx*snt+vy*(4*cnt-3),
    -z*n*snt+vz*cnt
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPILER
// ─────────────────────────────────────────────────────────────────────────────
function compileSatScriptFS(files,entry='main.sat'){
  const resolved=new Set(),objects={},modules={};
  const simConfig={duration:1,messages:[],uplinks:[],drag:false,j2:false,moon:false,sun:false,maneuvers:[]};
  const satellites=[],groundStations=[],constellations=[];

  function parseFile(fname){
    if(resolved.has(fname)) return; resolved.add(fname);
    const src=files[fname]; if(!src) throw new Error(`Import not found: "${fname}"`);
    const lines=src.split('\n'); let ctx=null,method=null,body=[],inConfig=false;
    function flush(){ if(!ctx||!method) return; const tgt=ctx.type==='object'?objects:modules; if(!tgt[ctx.name]) tgt[ctx.name]={methods:{}}; tgt[ctx.name].methods[method]=body.join('\n'); method=null; body=[]; }
    for(let i=0;i<lines.length;i++){
      const raw=lines[i],t=raw.trim(); if(!t||t.startsWith('#')||t.startsWith('//')) continue;
      const c=t.replace(/#.*$/,'').trim();
      // import
      const imp=c.match(/^import\s+["'](.+?)["']$/); if(imp){ flush(); const dir=fname.includes('/')?fname.replace(/\/[^/]+$/,''):''; let p=imp[1]; if(!p.startsWith('/')&&dir) p=dir+'/'+p; parseFile(p.replace(/\/\//g,'/')); continue; }
      // Config block
      if(c==='Config {'||c.startsWith('Config{')||c==='Config{'){inConfig=true; ctx=null; continue;}
      if(inConfig){
        if(c==='}'){inConfig=false;continue;}
        const cfgDrag=c.match(/^\s*drag\s*:\s*(true|false)/); if(cfgDrag){simConfig.drag=cfgDrag[1]==='true';continue;}
        const cfgJ2=c.match(/^\s*j2\s*:\s*(true|false)/); if(cfgJ2){simConfig.j2=cfgJ2[1]==='true';continue;}
        const cfgMoon=c.match(/^\s*moon\s*:\s*(true|false)/); if(cfgMoon){simConfig.moon=cfgMoon[1]==='true';continue;}
        const cfgSun=c.match(/^\s*sun\s*:\s*(true|false)/); if(cfgSun){simConfig.sun=cfgSun[1]==='true';continue;}
        continue;
      }
      // Simulate — check BEFORE any ctx blocks so it always fires
      const sim=c.match(/^Simulate\((.+?)\)$/); if(sim){ simConfig.duration=parseFloat(sim[1]); ctx=null; continue; }
      // send_message
      const sm4=c.match(/^send_message\(["'](.+?)["'],\s*["'](.+?)["'],\s*([\d.]+)\s*,\s*(\{.*\})\s*\)$/);
      if(sm4){ ctx=null; let d={}; try{d=JSON.parse(sm4[4].replace(/([{,]\s*)(\w+)\s*:/g,'$1"$2":'));}catch{} simConfig.messages.push({sat:sm4[1],event:sm4[2],time:parseFloat(sm4[3]),data:d}); continue; }
      const sm3=c.match(/^send_message\(["'](.+?)["'],\s*["'](.+?)["'],\s*([\d.]+)\s*\)$/);
      if(sm3){ ctx=null; simConfig.messages.push({sat:sm3[1],event:sm3[2],time:parseFloat(sm3[3]),data:{}}); continue; }
      // uplink
      const ul=c.match(/^uplink\(["'](.+?)["'],\s*["'](.+?)["'],\s*["'](.+?)["'],\s*([\d.]+)\s*(?:,\s*(\{.*\}))?\s*\)$/);
      if(ul){ ctx=null; let d={}; try{d=JSON.parse((ul[5]||'{}').replace(/([{,]\s*)(\w+)\s*:/g,'$1"$2":'));}catch{} simConfig.uplinks.push({station:ul[1],sat:ul[2],event:ul[3],time:parseFloat(ul[4]),data:d}); continue; }
      // Plan Maneuver
      const man=c.match(/^Plan\s+Maneuver\s+["'](.+?)["']\s*:/i);
      if(man){ flush(); ctx={type:'maneuver',ref:{name:man[1],sat:'',type:'hohmann',targetAlt:0,time:0}}; simConfig.maneuvers.push(ctx.ref); continue; }
      if(ctx&&ctx.type==='maneuver'){
        const sm=c.match(/^sat\s*:\s*["'](.+?)["']/); if(sm){ ctx.ref.sat=sm[1]; continue; }
        const tm=c.match(/^type\s*:\s*["']?(\w+)["']?/); if(tm){ ctx.ref.type=tm[1]; continue; }
        const ta=c.match(/^target_alt\s*:\s*([\d.]+)/); if(ta){ ctx.ref.targetAlt=parseFloat(ta[1]); continue; }
        const ti=c.match(/^time\s*:\s*([\d.]+)/); if(ti){ ctx.ref.time=parseFloat(ti[1]); continue; }
      }
      // New Satellite
      const satM=t.match(/^New\s+Satellite\s+["'](.+?)["']\s*:?$/i);
      if(satM){ flush(); const s={name:satM[1],altitude:400,inclination:51.6,raan:0,anomaly:0,sensorHalfAngleDeg:0,rendezvousTarget:''}; satellites.push(s); ctx={type:'satellite',ref:s}; continue; }
      if(ctx&&ctx.type==='satellite'){
        const altM=c.match(/^altitude\s*:\s*([\d.]+)/); if(altM){ ctx.ref.altitude=parseFloat(altM[1]); continue; }
        const incM=c.match(/^inclination\s*:\s*([\d.]+)/); if(incM){ ctx.ref.inclination=parseFloat(incM[1]); continue; }
        const raanM=c.match(/^raan\s*:\s*([\d.]+)/); if(raanM){ ctx.ref.raan=parseFloat(raanM[1]); continue; }
        const anom=c.match(/^anomaly\s*:\s*([\d.]+)/); if(anom){ ctx.ref.anomaly=parseFloat(anom[1]); continue; }
        const sens=c.match(/^sensor_angle\s*:\s*([\d.]+)/); if(sens){ ctx.ref.sensorHalfAngleDeg=parseFloat(sens[1]); continue; }
        const rdv=c.match(/^rendezvous\s*:\s*["'](.+?)["']/); if(rdv){ ctx.ref.rendezvousTarget=rdv[1]; continue; }
      }
      // New Constellation
      const conM=t.match(/^New\s+Constellation\s+["'](.+?)["']\s*:?$/i);
      if(conM){ flush(); const con={name:conM[1],planes:3,satsPerPlane:4,altitude:550,inclination:53,raan0:0,sensorHalfAngleDeg:0}; constellations.push(con); ctx={type:'constellation',ref:con}; continue; }
      if(ctx&&ctx.type==='constellation'){
        const plM=c.match(/^planes\s*:\s*(\d+)/); if(plM){ ctx.ref.planes=parseInt(plM[1]); continue; }
        const spM=c.match(/^sats_per_plane\s*:\s*(\d+)/); if(spM){ ctx.ref.satsPerPlane=parseInt(spM[1]); continue; }
        const altM=c.match(/^altitude\s*:\s*([\d.]+)/); if(altM){ ctx.ref.altitude=parseFloat(altM[1]); continue; }
        const incM=c.match(/^inclination\s*:\s*([\d.]+)/); if(incM){ ctx.ref.inclination=parseFloat(incM[1]); continue; }
        const r0M=c.match(/^raan0\s*:\s*([\d.]+)/); if(r0M){ ctx.ref.raan0=parseFloat(r0M[1]); continue; }
        const sens=c.match(/^sensor_angle\s*:\s*([\d.]+)/); if(sens){ ctx.ref.sensorHalfAngleDeg=parseFloat(sens[1]); continue; }
      }
      // New GroundStation
      const gsM=t.match(/^New\s+GroundStation\s+["'](.+?)["']\s*:?$/i);
      if(gsM){ flush(); const gs={name:gsM[1],lat:0,lon:0,alt:0,minElevDeg:5,freqMHz:437,txPowerW:2,txGainDbi:6}; groundStations.push(gs); ctx={type:'groundstation',ref:gs}; continue; }
      if(ctx&&ctx.type==='groundstation'){
        const latM=c.match(/^lat\s*:\s*(-?[\d.]+)/); if(latM){ ctx.ref.lat=parseFloat(latM[1]); continue; }
        const lonM=c.match(/^lon\s*:\s*(-?[\d.]+)/); if(lonM){ ctx.ref.lon=parseFloat(lonM[1]); continue; }
        const altM=c.match(/^alt\s*:\s*([\d.]+)/); if(altM){ ctx.ref.alt=parseFloat(altM[1]); continue; }
        const minM=c.match(/^min_elevation\s*:\s*([\d.]+)/); if(minM){ ctx.ref.minElevDeg=parseFloat(minM[1]); continue; }
        const frqM=c.match(/^freq_mhz\s*:\s*([\d.]+)/); if(frqM){ ctx.ref.freqMHz=parseFloat(frqM[1]); continue; }
        const txM=c.match(/^tx_power\s*:\s*([\d.]+)/); if(txM){ ctx.ref.txPowerW=parseFloat(txM[1]); continue; }
      }
      // Create object
      const obj=t.match(/^Create\s+new\s+object\s*->\s*(\w+)\s*:?$/i);
      if(obj){ flush(); ctx={name:obj[1],type:'object'}; if(!objects[obj[1]]) objects[obj[1]]={methods:{}}; continue; }
      // New Module
      const mod=t.match(/^New\s+Module\s+(\w+)\s*:?$/i);
      if(mod){ flush(); ctx={name:mod[1],type:'module'}; if(!modules[mod[1]]) modules[mod[1]]={methods:{}}; continue; }
      // add_event
      const ev=t.match(/^add_event\(["'](\w+)["'],\s*(.+)\)$/);
      if(ev&&ctx&&ctx.type!=='satellite'&&ctx.type!=='constellation'&&ctx.type!=='groundstation'){ flush(); method=`__event__${ev[1]}`; body=[`// params: ${ev[2]}`]; continue; }
      // method def
      const mdef=t.match(/^(\w+)\(([^)]*)\)\s*:?$/);
      if(mdef&&ctx&&ctx.type==='module'&&!t.includes('self.')&&!t.includes('=')&&!t.includes('+')&&!t.includes('-')){ flush(); method=mdef[1]; body=[`// params: ${mdef[2]}`]; continue; }
      if(ctx&&method&&ctx.type!=='satellite'&&ctx.type!=='constellation'&&ctx.type!=='groundstation'&&ctx.type!=='maneuver') body.push(raw);
    }
    flush();
  }
  parseFile(entry);
  // Expand constellations into satellites (Walker Delta pattern)
  constellations.forEach(con=>{
    const totalSats=con.planes*con.satsPerPlane;
    for(let p=0;p<con.planes;p++){
      const raan=con.raan0+p*(360/con.planes);
      for(let s=0;s<con.satsPerPlane;s++){
        // Walker: each plane offset by (360/totalSats) * plane_index, sats evenly spaced within plane
        const anomaly=(s*(360/con.satsPerPlane) + p*(360/totalSats)) % 360;
        satellites.push({name:`${con.name}-${p+1}${String.fromCharCode(65+s)}`,altitude:con.altitude,inclination:con.inclination,raan,anomaly,sensorHalfAngleDeg:con.sensorHalfAngleDeg,rendezvousTarget:'',_constellation:con.name});
      }
    }
  });
  if(satellites.length===0) satellites.push({name:'SAT-1',altitude:400,inclination:51.6,raan:0,anomaly:0,sensorHalfAngleDeg:0,rendezvousTarget:''});
  return {objects,modules,simConfig,satellites,groundStations,constellations,resolvedFiles:[...resolved]};
}

// ─────────────────────────────────────────────────────────────────────────────
// RUNTIME
// ─────────────────────────────────────────────────────────────────────────────
function createRuntime(ast){
  const logs=[];
  const emitQueue=[];

  function initSatState(sat){
    const r=RE+sat.altitude, v=Math.sqrt(GM/r);
    const inc=sat.inclination*DEG, raan=sat.raan*DEG, anom=(sat.anomaly||0)*DEG;
    // Perifocal (PQW) frame: P toward periapsis, Q 90° ahead in orbit, W along angular momentum
    // For circular orbit, anomaly = true anomaly = argument of latitude
    const cosO=Math.cos(raan), sinO=Math.sin(raan);
    const cosI=Math.cos(inc), sinI=Math.sin(inc);
    const cosA=Math.cos(anom), sinA=Math.sin(anom);
    // Position in PQW: [r·cosA, r·sinA, 0]
    // Velocity in PQW: [-v·sinA, v·cosA, 0]  (circular, e=0)
    // Rotation matrix R = Rz(-RAAN) · Rx(-inc) · Rz(-argPeri), argPeri=0 for us
    // Column vectors of rotation matrix:
    //   P-hat = [ cosO, sinO, 0 ]  (rotated by RAAN only, no inclination twist for P)
    //   Q-hat = [-sinO·cosI, cosO·cosI, sinI]
    //   W-hat = [ sinO·sinI,-cosO·sinI, cosI]  (not needed here)
    const Px= cosO,        Py= sinO,       Pz=0;
    const Qx=-sinO*cosI,   Qy= cosO*cosI,  Qz=sinI;
    // ECI position
    const px=r*(cosA*Px + sinA*Qx);
    const py=r*(cosA*Py + sinA*Qy);
    const pz=r*(cosA*Pz + sinA*Qz);
    // ECI velocity
    const vx=v*(-sinA*Px + cosA*Qx);
    const vy=v*(-sinA*Py + cosA*Qy);
    const vz=v*(-sinA*Pz + cosA*Qz);
    // Sanity: |pos|≈r, |vel|≈v, pos·vel≈0
    return {name:sat.name, x:px,y:py,z:pz, vx,vy,vz, pitch:0,yaw:0,roll:0,time:0,fuel:100,power:100,temperature:20,sunlit:true,_sat:sat};
  }

  const satStates=ast.satellites.map(initSatState);
  const histories=ast.satellites.map(()=>[]);
  const allModuleStates=ast.satellites.map(()=>{
    const ms={};
    for(const [name] of Object.entries(ast.modules)) ms[name]={angle:{pitch:0,yaw:0,roll:0},v:{x:0,y:0,z:0},rpm:0,temp:0,fuel:100,charge:100,burn_count:0};
    return ms;
  });

  // Rendezvous CW state
  const cwStates={};
  ast.satellites.forEach((sat,si)=>{
    if(sat.rendezvousTarget){ cwStates[sat.name]={state:[0,100,0,0,0.1,0],active:true}; }
  });

  function transpile(code){
    code=code.replace(/Sync\s*\{([^}]*)\}/gs,'$1');
    code=code.replace(/self\.angle\[["'](\w+)["']\]\s*\+=/g,'__mod__.angle["$1"] +=');
    code=code.replace(/self\.angle\[["'](\w+)["']\]/g,'__mod__.angle["$1"]');
    code=code.replace(/self\.v\[["']?(\w+)["']?\]\s*\+=/g,'__mod__.v["$1"] +=');
    code=code.replace(/self\.v\[["']?(\w+)["']?\]\s*-=/g,'__mod__.v["$1"] -=');
    code=code.replace(/self\.v\[["']?(\w+)["']?\]/g,'__mod__.v["$1"]');
    code=code.replace(/self\.(\w+)\s*\+=/g,'__mod__.$1 +=');
    code=code.replace(/self\.(\w+)\s*-=/g,'__mod__.$1 -=');
    code=code.replace(/self\.(\w+)\s*(?!\+|-|\*|\/|=)/g,'__mod__.$1');
    code=code.replace(/self\.(\w+)\s*=/g,'__mod__.$1 =');
    // emit
    code=code.replace(/emit\(["'](\w+)["'],\s*(.*?)\)/g,'__emit__("$1",$2)');
    // for x in arr:
    code=code.replace(/^(\s*)for\s+(\w+)\s+in\s+(.+?)\s*:\s*$/gm,'$1for(let $2 of $3){');
    // for i in range(...):
    code=code.replace(/^(\s*)for\s+(\w+)\s+in\s+range\((.+?)\)\s*:\s*$/gm,'$1for(let $2 of __lib__.range($3)){');
    // while x:
    code=code.replace(/^(\s*)while\s+(.+?)\s*:\s*$/gm,'$1while($2){');
    // if x:
    code=code.replace(/^(\s*)if\s+(.+?)\s*:\s*$/gm,'$1if($2){');
    // elif / else
    code=code.replace(/^(\s*)elif\s+(.+?)\s*:\s*$/gm,'$1} else if($2){');
    code=code.replace(/^(\s*)else\s*:\s*$/gm,'$1} else {');
    // let
    code=code.replace(/^(\s*)let\s+(\w+)\s*=/gm,'$1let $2 =');
    code=autoClose(code);
    // Module calls
    for(const mn of Object.keys(ast.modules)) code=code.replace(new RegExp(`${mn}\\.(\\w+)\\(([^)]*?)\\)`,'g'),(_,mt,a)=>`__callModule__("${mn}","${mt}",[${a}])`);
    return code;
  }

  function autoClose(code){
    const lines=code.split('\n'),out=[];let depth=0;
    for(let i=0;i<lines.length;i++){
      const l=lines[i],opens=(l.match(/\{/g)||[]).length,closes=(l.match(/\}/g)||[]).length;
      out.push(l);depth+=opens-closes;
      if(depth>0&&i<lines.length-1){ const ci=(l.match(/^(\s*)/)||['',''])[1].length,ni=(lines[i+1].match(/^(\s*)/)||['',''])[1].length; if(ni<=ci-2){out.push('}');depth--;} }
    }
    while(depth-->0) out.push('}');
    return out.join('\n');
  }

  function executeBody(bodyStr,localVars,extraCtx,satIdx){
    const code=transpile(bodyStr);
    const lines=code.split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('//')&&!l.startsWith('#'));
    if(!lines.length) return;
    const safeP=Object.keys(localVars).filter(k=>k&&/^\w+$/.test(k)&&k!=='packet');
    try{
      const fn=new Function('__sat__','__mod__','__callModule__','__lib__','__emit__','packet',...safeP,
        `const {Math,console,log,print,abs,ceil,floor,round,sqrt,pow,exp,log,log2,log10,sin,cos,tan,asin,acos,atan,atan2,sign,min,max,clamp,lerp,PI,E,TAU,INF,random,randFloat,randInt,choice,shuffle,sample,range,linspace,zeros,ones,sorted,reversed,enumerate,zip,flatten,unique,len,sum,mean,median,std,variance,dot,norm,normalize,cross3,cross2,int,float,str,bool,List,Dict,isFinite,isNaN,JSON,Array,Object}=__lib__;\n${lines.join('\n')}`);
      fn(satStates[satIdx]||{},extraCtx.__mod__||{},extraCtx.__callModule__||(()=>{}),STDLIB,extraCtx.__emit__||(()=>{}),localVars.packet||{},...safeP.map(k=>localVars[k]));
    }catch(e){ logs.push(`[ERR ${(satStates[satIdx]?.time||0).toFixed(3)}y] ${e.message}`); }
  }

  function callModule(modName,method,args,satIdx){
    const mod=ast.modules[modName]; if(!mod) return;
    const modState=allModuleStates[satIdx]?.[modName]; if(!modState) return;
    const methodBody=mod.methods[method]; if(!methodBody) return;
    const pre={angle:{...modState.angle},v:{...modState.v}};
    modState.angle={pitch:0,yaw:0,roll:0}; modState.v={x:0,y:0,z:0};
    const sigLine=methodBody.split('\n')[0];
    const pm=sigLine.match(/params:\s*(.+)/);
    const pnames=pm?pm[1].split(',').map(p=>p.trim()).filter(Boolean):[];
    const lv={}; pnames.forEach((p,i)=>{lv[p]=args[i];});
    const emitFn=(evt,val)=>emitQueue.push({satIdx,event:evt,value:val});
    executeBody(methodBody,lv,{__mod__:modState,__callModule__:(mn,mt,a)=>callModule(mn,mt,a,satIdx),__emit__:emitFn},satIdx);
    const st=satStates[satIdx];
    const {pitch:dP,yaw:dY,roll:dR}=modState.angle,{x:dVx,y:dVy,z:dVz}=modState.v;
    if(isFinite(dP)) st.pitch+=dP; if(isFinite(dY)) st.yaw+=dY; if(isFinite(dR)) st.roll+=dR;
    if(isFinite(dVx)) st.vx+=dVx; if(isFinite(dVy)) st.vy+=dVy; if(isFinite(dVz)) st.vz+=dVz;
    st.fuel=Math.max(0,st.fuel-(Math.abs(dVx||0)+Math.abs(dVy||0)+Math.abs(dVz||0))*10);
    modState.angle=pre.angle; modState.v=pre.v;
    logs.push(`[${st.time.toFixed(3)}y][${st.name}] ${modName}.${method}() Δyaw=${(dY||0).toFixed(4)} Δvx=${(dVx||0).toFixed(4)}`);
  }

  function handleMessage(satName,event,data,satIdx){
    for(const [,obj] of Object.entries(ast.objects)){
      const em=obj.methods[`__event__${event}`];
      if(em){ logs.push(`[${satStates[satIdx].time.toFixed(3)}y][${satName}] MSG:"${event}"`); executeBody(em,{packet:data},{__mod__:{},__callModule__:(mn,mt,a)=>callModule(mn,mt,a,satIdx),__emit__:(evt,val)=>emitQueue.push({satIdx,event:evt,value:val})},satIdx); }
    }
  }

  function simulate(){
    const {duration,messages,uplinks,drag,j2,moon,sun,maneuvers}=ast.simConfig;
    const gs=ast.groundStations||[];
    const YR_MIN=duration*365.25*24*60;
    const STEPS=Math.min(Math.round(YR_MIN/10),12000);
    const dt=duration/STEPS;
    const cfg={drag,j2,moon,sun};
    const sortedMsgs=[...messages].sort((a,b)=>a.time-b.time);
    const sortedUL=[...uplinks].sort((a,b)=>a.time-b.time);

    // Contact window tracking
    const contactWindows=gs.map(()=>ast.satellites.map(()=>[]));
    const inContact=gs.map(()=>ast.satellites.map(()=>null));
    // Conjunction log
    const conjunctions=[];
    // Coverage grid: 36x18 (10° cells)
    const covGrid=Array.from({length:18},()=>Array(36).fill(0));
    const covTotal=Array.from({length:18},()=>Array(36).fill(0));
    // Maneuver planned burns
    const plannedBurns=[];
    maneuvers.forEach(man=>{
      const si=ast.satellites.findIndex(s=>s.name===man.sat);
      if(si<0) return;
      const r1=RE+ast.satellites[si].altitude,r2=RE+man.targetAlt;
      const h=planHohmann(r1,r2);
      plannedBurns.push({satIdx:si,t1:man.time,t2:man.time+h.tofSec/YR,dv1:h.dv1,dv2:h.dv2,name:man.name});
      logs.push(`[PLAN][${man.name}] Hohmann ${ast.satellites[si].altitude}→${man.targetAlt}km Δv=${h.dvTotal.toFixed(3)}km/s ToF=${h.tofMin.toFixed(1)}min`);
    });

    for(let step=0;step<=STEPS;step++){
      const t=step*dt,tSec=t*YR;
      const earthRot=tSec*2*Math.PI/86164.1;

      // Direct messages
      for(const msg of sortedMsgs){
        if(Math.abs(msg.time-t)<dt/2&&!msg._fired){ msg._fired=true;
          const tgts=msg.sat==='*'?ast.satellites.map((_,i)=>i):ast.satellites.map((s,i)=>s.name===msg.sat?i:-1).filter(i=>i>=0);
          tgts.forEach(si=>handleMessage(ast.satellites[si].name,msg.event,msg.data,si)); }
      }
      // Planned burns
      for(const b of plannedBurns){
        if(Math.abs(b.t1-t)<dt/2&&!b._fired1){ b._fired1=true; const st=satStates[b.satIdx]; const v=Math.sqrt(st.vx**2+st.vy**2+st.vz**2),nx=st.vx/v,ny=st.vy/v,nz=st.vz/v; st.vx+=b.dv1*nx;st.vy+=b.dv1*ny;st.vz+=b.dv1*nz; st.fuel=Math.max(0,st.fuel-Math.abs(b.dv1)*50); logs.push(`[${t.toFixed(3)}y][${st.name}] BURN1 "${b.name}" Δv=${b.dv1.toFixed(4)}km/s`); }
        if(Math.abs(b.t2-t)<dt/2&&!b._fired2){ b._fired2=true; const st=satStates[b.satIdx]; const v=Math.sqrt(st.vx**2+st.vy**2+st.vz**2),nx=st.vx/v,ny=st.vy/v,nz=st.vz/v; st.vx+=b.dv2*nx;st.vy+=b.dv2*ny;st.vz+=b.dv2*nz; st.fuel=Math.max(0,st.fuel-Math.abs(b.dv2)*50); logs.push(`[${t.toFixed(3)}y][${st.name}] BURN2 "${b.name}" Δv=${b.dv2.toFixed(4)}km/s`); }
      }

      // Advance satellites
      satStates.forEach((st,si)=>{
        if(!isFinite(st.x)) return;
        st.time=t;
        const totalSec=dt*YR,subDt=30,nSub=Math.max(1,Math.round(totalSec/subDt));
        let pos=[st.x,st.y,st.z],vel=[st.vx,st.vy,st.vz];
        for(let s=0;s<nSub;s++){ if(!isFinite(pos[0])) break; [pos,vel]=rk4Step(pos,vel,totalSec/nSub,cfg,tSec+s*totalSec/nSub); }
        [st.x,st.y,st.z]=pos; [st.vx,st.vy,st.vz]=vel;
        // Guard: if orbit exploded, freeze satellite and log
        const rCheck=Math.sqrt(st.x**2+st.y**2+st.z**2);
        if(!isFinite(rCheck)||rCheck>1e7||rCheck<RE*0.9){
          logs.push(`[${t.toFixed(3)}y][${st.name}] ORBIT UNSTABLE r=${rCheck.toFixed(0)}km — frozen`);
          [st.x,st.y,st.z]=[pos[0],pos[1],pos[2]].map(()=>NaN); return;
        }
        st.pitch+=0.0003*Math.sin(t*3+si);
        const r=Math.sqrt(st.x**2+st.y**2+st.z**2);
        const eclipsed=inEclipse(pos,tSec); st.sunlit=!eclipsed;
        st.temperature=eclipsed?-60+Math.sin(t*10)*5:80+Math.sin(t*7)*15;
        if(eclipsed) st.power=Math.max(0,st.power-0.1); else st.power=Math.min(100,st.power+0.3);

        // CW rendezvous
        if(cwStates[st.name]?.active){
          const cws=cwStates[st.name];
          const tgtIdx=satStates.findIndex(s=>s.name===ast.satellites[si].rendezvousTarget);
          if(tgtIdx>=0){ const tgt=satStates[tgtIdx]; const n=Math.sqrt(GM/(r**3)); cws.state=cwPropagate(cws.state,totalSec,n); const d=Math.sqrt(cws.state[0]**2+cws.state[1]**2+cws.state[2]**2); if(d<1) logs.push(`[${t.toFixed(3)}y][${st.name}] RENDEZVOUS ACHIEVED d=${d.toFixed(2)}km`); }
        }

        // GS contact
        const losData={};
        gs.forEach((station,gi)=>{
          const gsPos=gsECEF(station,earthRot);
          const los=losCheck([st.x,st.y,st.z],gsPos);
          const lb=los.visible?linkBudget(los.rangeKm,station.freqMHz,station.txPowerW,station.txGainDbi):{linkOk:false,snrDb:-99,dataRateBps:0};
          losData[station.name]={...los,...lb};
          const vis=los.visible&&los.elevDeg>=station.minElevDeg;
          if(vis&&!inContact[gi][si]){ inContact[gi][si]={start:t,maxElev:los.elevDeg,maxSnr:lb.snrDb,uplinksFired:[]}; logs.push(`[${t.toFixed(3)}y][${st.name}] AOS:${station.name} el=${los.elevDeg.toFixed(1)}°`); }
          else if(vis&&inContact[gi][si]){ if(los.elevDeg>inContact[gi][si].maxElev) inContact[gi][si].maxElev=los.elevDeg; if(lb.snrDb>inContact[gi][si].maxSnr) inContact[gi][si].maxSnr=lb.snrDb; }
          else if(!vis&&inContact[gi][si]){ const w=inContact[gi][si]; contactWindows[gi][si].push({start:w.start,end:t,maxElev:w.maxElev,maxSnr:w.maxSnr,uplinksFired:w.uplinksFired}); logs.push(`[${t.toFixed(3)}y][${st.name}] LOS:${station.name}`); inContact[gi][si]=null; }
        });

        // Uplinks
        for(const ul of sortedUL){
          if(Math.abs(ul.time-t)<dt/2&&!ul._fired){
            const satIdx2=ast.satellites.findIndex(s=>s.name===ul.sat);
            if(satIdx2===si){ const gsIdx=gs.findIndex(g=>g.name===ul.station); ul._fired=true;
              if(gsIdx>=0){ const gsPos=gsECEF(gs[gsIdx],earthRot); const los=losCheck([st.x,st.y,st.z],gsPos); const ok=los.visible&&los.elevDeg>=gs[gsIdx].minElevDeg; ul._result={visible:ok,...los};
                if(ok){ handleMessage(ul.sat,ul.event,{...ul.data,_from:ul.station,_elev:los.elevDeg,_range:los.rangeKm},si); if(inContact[gsIdx][si]) inContact[gsIdx][si].uplinksFired.push(ul.event); logs.push(`[${t.toFixed(3)}y][${ul.station}→${ul.sat}] UPLINK ✓ "${ul.event}"`); }
                else logs.push(`[${t.toFixed(3)}y][${ul.station}→${ul.sat}] BLOCKED "${ul.event}" el=${los.elevDeg.toFixed(1)}°`);
              }
            }
          }
        }

        // Coverage grid update
        const lat=Math.asin(st.z/r)/DEG;
        const lon=(Math.atan2(st.y,st.x)/DEG+earthRot/DEG*0+t*YR*360/86164)%360-180;
        const satDef=ast.satellites[si];
        if(satDef.sensorHalfAngleDeg>0){
          const halfAng=satDef.sensorHalfAngleDeg*DEG;
          const footprintDeg=Math.asin(Math.sin(halfAng)*r/RE)/DEG;
          for(let la=-90;la<90;la+=10){ for(let lo=-180;lo<180;lo+=10){
            const dlat=Math.abs(lat-la-5),dlon=Math.min(Math.abs(lon-lo-5),360-Math.abs(lon-lo-5));
            const dist=Math.sqrt(dlat**2+dlon**2);
            const ri=Math.floor((la+90)/10),ci=Math.floor((lo+180)/10);
            covTotal[ri][ci]++;
            if(dist<footprintDeg) covGrid[ri][ci]++;
          }}
        }

        // Process emitted events
        while(emitQueue.length){ const eq=emitQueue.shift(); handleMessage(ast.satellites[eq.satIdx].name,eq.event,{value:eq.value},eq.satIdx); }

        histories[si].push({time:t,x:st.x,y:st.y,z:st.z,vx:st.vx,vy:st.vy,vz:st.vz,pitch:st.pitch,yaw:st.yaw,roll:st.roll,fuel:st.fuel,power:st.power,temperature:st.temperature,r,alt:r-RE,lat,lon,sunlit:st.sunlit?1:0,losData});
      });

      // Conjunction detection (pairwise, sample every 10 steps)
      if(step%10===0){ for(let a=0;a<satStates.length-1;a++) for(let b=a+1;b<satStates.length;b++){
        const sa=satStates[a],sb=satStates[b]; if(!isFinite(sa.x)||!isFinite(sb.x)) continue;
        const d=Math.sqrt((sa.x-sb.x)**2+(sa.y-sb.y)**2+(sa.z-sb.z)**2);
        if(d<50){ conjunctions.push({time:t,sat1:sa.name,sat2:sb.name,distKm:d}); logs.push(`[${t.toFixed(3)}y] CONJUNCTION ${sa.name}↔${sb.name} d=${d.toFixed(1)}km`); }
      }}
    }
    // Close open windows
    gs.forEach((_,gi)=>ast.satellites.forEach((_,si)=>{ if(inContact[gi][si]){ const w=inContact[gi][si]; contactWindows[gi][si].push({start:w.start,end:duration,maxElev:w.maxElev,maxSnr:w.maxSnr,uplinksFired:w.uplinksFired}); } }));
    return {histories,satNames:ast.satellites.map(s=>s.name),satDefs:ast.satellites,groundStations:gs,contactWindows,uplinks:sortedUL,conjunctions,covGrid,covTotal,plannedBurns,logs,simConfig:ast.simConfig};
  }
  return {simulate};
}

// ─────────────────────────────────────────────────────────────────────────────
// MINI CHART
// ─────────────────────────────────────────────────────────────────────────────
function MiniChart({data,field,color,label,unit=''}){
  if(!data||data.length<2) return null;
  const vals=data.map(d=>d[field]).filter(isFinite); if(!vals.length) return null;
  const mn=Math.min(...vals),mx=Math.max(...vals),rng=mx-mn||1;
  const W=220,H=48,pts=vals.map((v,i)=>`${(i/(vals.length-1))*W},${H-((v-mn)/rng)*H}`).join(' ');
  return(<div style={{marginBottom:8}}>
    <div style={{display:'flex',justifyContent:'space-between',marginBottom:1}}>
      <span style={{fontSize:9,color:'#8899aa',fontFamily:'monospace',letterSpacing:1,textTransform:'uppercase'}}>{label}</span>
      <span style={{fontSize:11,color,fontFamily:'monospace',fontWeight:700}}>{vals[vals.length-1].toFixed(3)}{unit}</span>
    </div>
    <svg width={W} height={H} style={{display:'block',borderRadius:3,background:'rgba(0,0,0,0.2)'}}>
      <defs><linearGradient id={`g${field}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.3"/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient></defs>
      <polygon points={`0,${H} ${pts} ${W},${H}`} fill={`url(#g${field})`}/>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round"/>
    </svg>
  </div>);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2D ORBIT CANVAS (orthographic projection, draggable)
// ─────────────────────────────────────────────────────────────────────────────
function OrbitCanvas2D({histories,satNames,satDefs,playhead,groundStations}){
  const ref=useRef(null),camRef=useRef({theta:0.6,phi:1.1}),dragRef=useRef(null);
  function project(x,y,z,W,H,sc){
    const {theta,phi}=camRef.current;
    const rx=x*Math.cos(theta)+y*Math.sin(theta);
    const rz=-x*Math.sin(theta)*Math.cos(phi)+y*Math.cos(theta)*Math.cos(phi)-z*Math.sin(phi);
    return [W/2+rx*sc,H/2-rz*sc];
  }
  function draw(){
    if(!ref.current||!histories?.length) return;
    const c=ref.current,ctx=c.getContext('2d'),W=c.width,H=c.height;
    ctx.clearRect(0,0,W,H); ctx.fillStyle='#040c18'; ctx.fillRect(0,0,W,H);
    for(let i=0;i<70;i++){ ctx.fillStyle='rgba(255,255,255,0.5)'; ctx.fillRect((Math.sin(i*137.5)*0.5+0.5)*W,(Math.cos(i*137.5)*0.5+0.5)*H,1,1); }
    let maxR=7500;
    histories.forEach(h=>{ if(h.length){ const mx=Math.max(...h.map(d=>d.r||0).filter(isFinite)); if(mx>maxR) maxR=mx; }});
    const sc=(Math.min(W,H)/2)*0.78/maxR; if(!isFinite(sc)||sc<=0) return;
    const er=RE*sc; if(!isFinite(er)||er<=0) return;
    // Earth
    const eg=ctx.createRadialGradient(W/2,H/2,0,W/2,H/2,er);
    eg.addColorStop(0,'#1a4a8a'); eg.addColorStop(0.6,'#1a6a3a'); eg.addColorStop(1,'#0a1e40');
    ctx.beginPath(); ctx.arc(W/2,H/2,er,0,Math.PI*2); ctx.fillStyle=eg; ctx.fill();
    const ag=ctx.createRadialGradient(W/2,H/2,er,W/2,H/2,er*1.07);
    ag.addColorStop(0,'rgba(30,120,255,0.18)'); ag.addColorStop(1,'rgba(0,0,0,0)');
    ctx.beginPath(); ctx.arc(W/2,H/2,er*1.07,0,Math.PI*2); ctx.fillStyle=ag; ctx.fill();
    // Equator
    ctx.setLineDash([2,4]); ctx.strokeStyle='rgba(0,100,200,0.2)'; ctx.lineWidth=0.8;
    ctx.beginPath();
    for(let a=0;a<=360;a+=3){ const rad=a*Math.PI/180,[px,py]=project(RE*Math.cos(rad),RE*Math.sin(rad),0,W,H,sc); a===0?ctx.moveTo(px,py):ctx.lineTo(px,py); }
    ctx.stroke(); ctx.setLineDash([]);
    // Orbits
    histories.forEach((h,si)=>{
      if(!h.length) return;
      const col=SAT_COLORS[si%SAT_COLORS.length];
      const endIdx=Math.min(Math.floor(playhead*h.length), h.length-1);
      const firstR2=h[0]?Math.sqrt(h[0].x**2+h[0].y**2+h[0].z**2):6771;
      const orbitPeriodYr2=(2*Math.PI*Math.sqrt(firstR2**3/GM))/YR;
      const simDurYr2=(h[h.length-1]?.time||1);
      const ppo=Math.max(4, Math.round(h.length * orbitPeriodYr2 / simDurYr2));
      const slice=h.slice(Math.max(0,endIdx-ppo),endIdx+1);
      ctx.beginPath(); ctx.strokeStyle=col+'88'; ctx.lineWidth=1.2;
      slice.forEach((d,i)=>{ if(!isFinite(d.x)) return; const [px,py]=project(d.x,d.y,d.z,W,H,sc); i===0?ctx.moveTo(px,py):ctx.lineTo(px,py); });
      ctx.stroke();
      // Ghost ring — r × v defines orbital plane (robust, no dependency on second history point)
      if(endIdx>=0){ const d0=h[endIdx]; if(isFinite(d0?.x)&&isFinite(d0?.vx)){
        const r0=Math.sqrt(d0.x**2+d0.y**2+d0.z**2);
        const wnx=d0.y*d0.vz-d0.z*d0.vy,wny=d0.z*d0.vx-d0.x*d0.vz,wnz=d0.x*d0.vy-d0.y*d0.vx;
        const wnl=Math.sqrt(wnx*wnx+wny*wny+wnz*wnz)||1;
        const onx=wnx/wnl,ony=wny/wnl,onz=wnz/wnl;
        const oux=d0.x/r0,ouy=d0.y/r0,ouz=d0.z/r0;
        const ovx=ony*ouz-onz*ouy,ovy=onz*oux-onx*ouz,ovz=onx*ouy-ony*oux;
        ctx.beginPath(); ctx.strokeStyle=col+'22'; ctx.lineWidth=0.8;
        for(let a=0;a<=128;a++){ const ang=a/128*Math.PI*2; const [px,py]=project(r0*(oux*Math.cos(ang)+ovx*Math.sin(ang)),r0*(ouy*Math.cos(ang)+ovy*Math.sin(ang)),r0*(ouz*Math.cos(ang)+ovz*Math.sin(ang)),W,H,sc); a===0?ctx.moveTo(px,py):ctx.lineTo(px,py); }
        ctx.stroke();
        // Sensor cone outline
        const sd=satDefs?.[si]; if(sd?.sensorHalfAngleDeg>0){
          const ha=sd.sensorHalfAngleDeg*Math.PI/180;
          const pos=[d0.x,d0.y,d0.z],rp=Math.sqrt(d0.x**2+d0.y**2+d0.z**2);
          const ndir=[-pos[0]/rp,-pos[1]/rp,-pos[2]/rp];
          const fp=RE/rp; const tipX=d0.x*sc,tipY=d0.z*sc;
          const baseR=rp*Math.sin(ha)*sc; const baseLen=rp*Math.cos(ha)*sc;
          const angle=Math.atan2(tipY-H/2,tipX-W/2);
          ctx.beginPath(); ctx.strokeStyle=col+'44'; ctx.lineWidth=0.8; ctx.setLineDash([2,3]);
          ctx.moveTo(tipX,tipY); ctx.lineTo(tipX+baseLen*Math.cos(angle+Math.PI)+baseR*Math.cos(angle+Math.PI/2),tipY+baseLen*Math.sin(angle+Math.PI)+baseR*Math.sin(angle+Math.PI/2));
          ctx.moveTo(tipX,tipY); ctx.lineTo(tipX+baseLen*Math.cos(angle+Math.PI)-baseR*Math.cos(angle+Math.PI/2),tipY+baseLen*Math.sin(angle+Math.PI)-baseR*Math.sin(angle+Math.PI/2));
          ctx.stroke(); ctx.setLineDash([]);
        }
        // Sat dot
        const [sx2,sy2]=project(d0.x,d0.y,d0.z,W,H,sc);
        ctx.beginPath(); ctx.arc(sx2,sy2,4,0,Math.PI*2); ctx.fillStyle=col; ctx.fill();
        ctx.beginPath(); ctx.arc(sx2,sy2,9,0,Math.PI*2); ctx.strokeStyle=col+'55'; ctx.lineWidth=1; ctx.stroke();
        ctx.fillStyle=col; ctx.font='9px monospace'; ctx.fillText(satNames[si]||'SAT',sx2+11,sy2+4);
      }}
    });
    ctx.font='8px monospace'; ctx.fillStyle='rgba(0,150,255,0.4)';
    const aL=RE*0.7;
    const [xx,xy]=project(aL,0,0,W,H,sc); ctx.fillText('X',xx,xy);
    const [yx,yy]=project(0,aL,0,W,H,sc); ctx.fillText('Y',yx,yy);
    const [zx,zy]=project(0,0,aL,W,H,sc); ctx.fillText('Z',zx,zy);
  }
  useEffect(()=>draw(),[histories,satNames,satDefs,playhead,groundStations]);
  function onMouseDown(e){ dragRef.current={x:e.clientX,y:e.clientY,...camRef.current}; }
  function onMouseMove(e){ if(!dragRef.current) return; camRef.current.theta=dragRef.current.theta-(e.clientX-dragRef.current.x)*0.008; camRef.current.phi=Math.max(0.1,Math.min(Math.PI-0.1,dragRef.current.phi+(e.clientY-dragRef.current.y)*0.008)); draw(); }
  function onMouseUp(){ dragRef.current=null; }
  return(<div><canvas ref={ref} width={320} height={320} style={{borderRadius:10,border:'1px solid rgba(0,200,255,0.12)',display:'block',cursor:'grab'}} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}/><div style={{fontSize:8,color:'#335566',marginTop:4}}>drag to rotate</div></div>);
}

// ─────────────────────────────────────────────────────────────────────────────
// GROUND TRACK
// ─────────────────────────────────────────────────────────────────────────────
function GroundTrack({histories,satNames,satDefs,playhead,groundStations,covGrid,covTotal}){
  const ref=useRef(null);
  useEffect(()=>{
    if(!ref.current||!histories?.length) return;
    const c=ref.current,ctx=c.getContext('2d'),W=c.width,H=c.height;
    ctx.clearRect(0,0,W,H); ctx.fillStyle='#061824'; ctx.fillRect(0,0,W,H);
    // Coverage heatmap
    if(covGrid&&covTotal){ for(let r=0;r<18;r++) for(let cl=0;cl<36;cl++){ const t2=covTotal[r][cl]; if(t2>0){ const frac=Math.min(1,covGrid[r][cl]/t2*10); const x=cl*(W/36),y=r*(H/18); ctx.fillStyle=`rgba(0,180,100,${frac*0.35})`; ctx.fillRect(x,y,W/36+1,H/18+1); }}}
    // Grid
    ctx.strokeStyle='rgba(0,80,120,0.25)'; ctx.lineWidth=0.3;
    for(let lat=-90;lat<=90;lat+=30){ const y=H*(90-lat)/180; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
    for(let lon=-180;lon<=180;lon+=30){ const x=W*(lon+180)/360; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
    ctx.strokeStyle='rgba(0,150,200,0.3)'; ctx.lineWidth=0.8; ctx.beginPath(); ctx.moveTo(0,H/2); ctx.lineTo(W,H/2); ctx.stroke();
    ctx.fillStyle='rgba(0,100,150,0.5)'; ctx.font='7px monospace'; ctx.fillText('90°N',2,8); ctx.fillText('EQ',2,H/2+4); ctx.fillText('90°S',2,H-2);
    // GS footprints
    (groundStations||[]).forEach((gs,gi)=>{
      const col=GS_COLORS[gi%GS_COLORS.length],gx=W*(gs.lon+180)/360,gy=H*(90-gs.lat)/180;
      const fd=Math.acos(RE/(RE+400))/DEG; ctx.beginPath(); ctx.ellipse(gx,gy,fd/360*W*2,fd/180*H,0,0,Math.PI*2); ctx.strokeStyle=col+'44'; ctx.lineWidth=0.8; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(gx,gy,4,0,Math.PI*2); ctx.fillStyle=col; ctx.fill();
      ctx.beginPath(); ctx.arc(gx,gy,7,0,Math.PI*2); ctx.strokeStyle=col+'88'; ctx.lineWidth=1.2; ctx.stroke();
      ctx.fillStyle=col; ctx.font='bold 8px monospace'; ctx.fillText(gs.name,gx+9,gy+3);
    });
    // Sat tracks
    histories.forEach((h,si)=>{
      if(!h.length) return;
      const col=SAT_COLORS[si%SAT_COLORS.length];
      const slice=h.slice(0,Math.floor(playhead*h.length)+1);
      ctx.strokeStyle=col+'88'; ctx.lineWidth=1.2; ctx.beginPath(); let started=false,prevLon=null;
      slice.forEach(d=>{ if(!isFinite(d.lat)||!isFinite(d.lon)) return; const px=W*(d.lon+180)/360,py=H*(90-d.lat)/180; if(prevLon!==null&&Math.abs(d.lon-prevLon)>180){ctx.stroke();ctx.beginPath();started=false;} if(!started){ctx.moveTo(px,py);started=true;}else ctx.lineTo(px,py); prevLon=d.lon; }); ctx.stroke();
      // Sensor footprint circle on ground
      const sd=satDefs?.[si];
      if(sd?.sensorHalfAngleDeg>0&&slice.length>0){
        const last=slice[slice.length-1]; if(isFinite(last.lat)){
          const ha=sd.sensorHalfAngleDeg*DEG,r0=last.r||7000,fd2=Math.asin(Math.sin(ha)*r0/RE)/DEG;
          const px=W*(last.lon+180)/360,py=H*(90-last.lat)/180;
          ctx.beginPath(); ctx.ellipse(px,py,fd2/360*W*2,fd2/180*H,0,0,Math.PI*2); ctx.strokeStyle=col+'66'; ctx.lineWidth=1; ctx.stroke();
          ctx.fillStyle=col+'18'; ctx.fill();
        }
      }
      if(slice.length>0){ const last=slice[slice.length-1]; if(isFinite(last.lat)&&isFinite(last.lon)){ const px=W*(last.lon+180)/360,py=H*(90-last.lat)/180;
        (groundStations||[]).forEach((gs,gi)=>{ const los=last.losData?.[gs.name]; if(los?.visible&&los.elevDeg>=(gs.minElevDeg||5)){ const gx=W*(gs.lon+180)/360,gy=H*(90-gs.lat)/180; ctx.beginPath(); ctx.moveTo(px,py); ctx.lineTo(gx,gy); ctx.strokeStyle=SAT_COLORS[si%SAT_COLORS.length]+'66'; ctx.lineWidth=1; ctx.setLineDash([2,3]); ctx.stroke(); ctx.setLineDash([]); }});
        ctx.beginPath(); ctx.arc(px,py,4,0,Math.PI*2); ctx.fillStyle=col; ctx.fill(); ctx.fillStyle=col; ctx.font='8px monospace'; ctx.fillText(satNames[si],px+6,py+3);
      }}
    });
  },[histories,satNames,satDefs,playhead,groundStations,covGrid,covTotal]);
  return <canvas ref={ref} width={540} height={270} style={{borderRadius:8,border:'1px solid rgba(0,150,200,0.15)',display:'block'}}/>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3D ORBIT (Three.js)
// ─────────────────────────────────────────────────────────────────────────────
function OrbitCanvas3D({histories,satNames,satDefs,playhead,groundStations}){
  const ref=useRef(null),stateRef=useRef({}),animRef=useRef(null),propsRef=useRef({histories,satNames,satDefs,playhead,groundStations});
  useEffect(()=>{ propsRef.current={histories,satNames,satDefs,playhead,groundStations}; updateScene(); },[histories,satNames,satDefs,playhead,groundStations]);
  useEffect(()=>{ if(window.THREE){initThree();return;} const s=document.createElement('script'); s.src='https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'; s.onload=initThree; document.head.appendChild(s); return ()=>cancelAnimationFrame(animRef.current); },[]);

  function updateScene(){
    const s=stateRef.current; if(!s.scene) return;
    const THREE=window.THREE,{histories:h,satNames:names,satDefs:defs,playhead:ph,groundStations:gs}=propsRef.current;
    s.dynObjs?.forEach(o=>s.scene.remove(o)); s.dynObjs=[];
    if(!h?.length) return;
    const sc=1/1000;
    h.forEach((hist,si)=>{
      if(!hist.length) return;
      const col=new THREE.Color(SAT_COLORS[si%SAT_COLORS.length]);
      const endIdx=Math.min(Math.floor(ph*hist.length), hist.length-1);
      // Points per orbit: use Kepler T = 2π√(r³/GM), sim dt = duration/nPts
      const firstR=hist[0]?Math.sqrt(hist[0].x**2+hist[0].y**2+hist[0].z**2):6771;
      const orbitPeriodYr=(2*Math.PI*Math.sqrt(firstR**3/GM))/YR;
      const simDurYr=(hist[hist.length-1]?.time||1);
      const ppo=Math.max(4, Math.round(hist.length * orbitPeriodYr / simDurYr));
      // Show 1 orbit trail
      const trailLen=Math.min(ppo, endIdx);
      const slice=hist.slice(Math.max(0,endIdx-trailLen), endIdx+1);
      // Trail
      const pts=slice.filter(d=>isFinite(d.x)&&isFinite(d.y)&&isFinite(d.z)).map(d=>new THREE.Vector3(d.x*sc,d.z*sc,d.y*sc));
      if(pts.length>1){ const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:col,opacity:0.9,transparent:false})); s.scene.add(line); s.dynObjs.push(line); }
      // Ghost ring — use position × velocity to define orbital plane (always valid)
      if(endIdx>=0 && endIdx<hist.length){ const d0=hist[endIdx]; if(isFinite(d0?.x) && isFinite(d0?.vx)){
        const r0=Math.sqrt(d0.x**2+d0.y**2+d0.z**2)*sc;
        // Orbital plane normal = r × v
        const rx=d0.x*sc, ry=d0.z*sc, rz=d0.y*sc;   // scene coords (y-up: swap y/z)
        const vvx=d0.vx*sc, vvy=d0.vz*sc, vvz=d0.vy*sc;
        const wnx=ry*vvz-rz*vvy, wny=rz*vvx-rx*vvz, wnz=rx*vvy-ry*vvx;
        const wnl=Math.sqrt(wnx*wnx+wny*wny+wnz*wnz)||1;
        const nx=wnx/wnl, ny=wny/wnl, nz=wnz/wnl;
        // In-plane unit vectors: u = r̂, v = n̂ × r̂
        const rl=Math.sqrt(rx*rx+ry*ry+rz*rz)||1;
        const ux=rx/rl, uy=ry/rl, uz=rz/rl;
        const vx2=ny*uz-nz*uy, vy2=nz*ux-nx*uz, vz2=nx*uy-ny*ux;
        const rp=[]; for(let a=0;a<=128;a++){ const ang=a/128*Math.PI*2; rp.push(new THREE.Vector3(r0*(ux*Math.cos(ang)+vx2*Math.sin(ang)),r0*(uy*Math.cos(ang)+vy2*Math.sin(ang)),r0*(uz*Math.cos(ang)+vz2*Math.sin(ang)))); }
        if(rp.every(p=>isFinite(p.x)&&isFinite(p.y)&&isFinite(p.z))){
          const ring=new THREE.Line(new THREE.BufferGeometry().setFromPoints(rp),new THREE.LineBasicMaterial({color:col,opacity:0.18,transparent:true})); s.scene.add(ring); s.dynObjs.push(ring);
        }
        // Sat sphere + glow
        const sx=d0.x*sc,sy=d0.z*sc,sz=d0.y*sc;
        const mesh=new THREE.Mesh(new THREE.SphereGeometry(0.18,16,16),new THREE.MeshBasicMaterial({color:col})); mesh.position.set(sx,sy,sz); s.scene.add(mesh); s.dynObjs.push(mesh);
        const g1=new THREE.Mesh(new THREE.SphereGeometry(0.32,16,16),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.22,side:THREE.BackSide})); g1.position.set(sx,sy,sz); s.scene.add(g1); s.dynObjs.push(g1);
        const g2=new THREE.Mesh(new THREE.SphereGeometry(0.52,16,16),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.07,side:THREE.BackSide})); g2.position.set(sx,sy,sz); s.scene.add(g2); s.dynObjs.push(g2);
        // Velocity arrow — fixed small size, just shows direction
        const vMag=Math.sqrt(d0.vx**2+d0.vy**2+d0.vz**2)||1;
        const arrLen=0.5, headLen=0.12, headW=0.07;
        const arr=new THREE.ArrowHelper(new THREE.Vector3(d0.vx/vMag,d0.vz/vMag,d0.vy/vMag),new THREE.Vector3(sx,sy,sz),arrLen,col.getHex(),headLen,headW);
        s.scene.add(arr); s.dynObjs.push(arr);
        // Sensor cone — nadir-pointing, fixed visual size proportional to satellite altitude
        const sd=defs?.[si]; if(sd?.sensorHalfAngleDeg>0){
          const ha=sd.sensorHalfAngleDeg*DEG;
          // Height = half the altitude in scene units, capped so it doesn't dwarf Earth
          const altSc=(Math.sqrt(d0.x**2+d0.y**2+d0.z**2)-RE)*sc;
          const coneH=Math.min(altSc*0.85, 1.2);
          const coneR=Math.tan(ha)*coneH;
          const coneMesh=new THREE.Mesh(
            new THREE.ConeGeometry(coneR,coneH,24,1,true),
            new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.15,side:THREE.FrontSide})
          );
          // Nadir direction: from sat toward Earth center
          const nadirDir=new THREE.Vector3(-sx,-sy,-sz).normalize();
          // Cone's default axis is +Y; rotate to nadir
          coneMesh.position.set(sx+nadirDir.x*coneH/2, sy+nadirDir.y*coneH/2, sz+nadirDir.z*coneH/2);
          coneMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), nadirDir);
          s.scene.add(coneMesh); s.dynObjs.push(coneMesh);
          // Cone outline rings (top and base) for clarity
          const ringPts=[]; for(let a=0;a<=64;a++){const ang=a/64*Math.PI*2;ringPts.push(new THREE.Vector3(Math.cos(ang)*coneR,0,Math.sin(ang)*coneR));}
          const ringGeom=new THREE.BufferGeometry().setFromPoints(ringPts);
          const ringLine=new THREE.Line(ringGeom,new THREE.LineBasicMaterial({color:col,opacity:0.4,transparent:true}));
          ringLine.position.set(sx+nadirDir.x*coneH, sy+nadirDir.y*coneH, sz+nadirDir.z*coneH);
          ringLine.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), nadirDir);
          s.scene.add(ringLine); s.dynObjs.push(ringLine);
        }
        // Label
        const cv=document.createElement('canvas'); cv.width=128; cv.height=32;
        const lc=cv.getContext('2d'); lc.fillStyle='rgba(0,0,0,0)'; lc.fillRect(0,0,128,32);
        lc.font='bold 18px monospace'; lc.fillStyle=SAT_COLORS[si%SAT_COLORS.length]; lc.fillText(names[si]||`S${si}`,4,22);
        const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true})); sp.position.set(sx+0.5,sy+0.5,sz); sp.scale.set(1.8,0.45,1); s.scene.add(sp); s.dynObjs.push(sp);
        // Maneuver Δv arrows stored in history via plannedBurns — show as red arrows if within dt
      }}
    });
    // Ground station markers on Earth surface
    (gs||[]).forEach((station,gi)=>{
      const col2=new THREE.Color(GS_COLORS[gi%GS_COLORS.length]);
      const lat=station.lat*DEG,lon=station.lon*DEG,r2=(RE+station.alt)*sc;
      const x=r2*Math.cos(lat)*Math.cos(lon),y=r2*Math.sin(lat),z2=r2*Math.cos(lat)*Math.sin(lon);
      const m=new THREE.Mesh(new THREE.SphereGeometry(0.05,8,8),new THREE.MeshBasicMaterial({color:col2})); m.position.set(x,y,z2); s.scene.add(m); s.dynObjs.push(m);
      const pole=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x,y,z2),new THREE.Vector3(x*1.08,y*1.08,z2*1.08)]),new THREE.LineBasicMaterial({color:col2,opacity:0.6,transparent:true})); s.scene.add(pole); s.dynObjs.push(pole);
    });
  }

  function initThree(){
    const THREE=window.THREE; if(!ref.current||stateRef.current.renderer) return;
    const W=ref.current.clientWidth||320,H=300;
    const renderer=new THREE.WebGLRenderer({canvas:ref.current,antialias:true}); renderer.setSize(W,H); renderer.setClearColor(0x040c18,1);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(50,W/H,0.01,500); camera.position.set(0,8,14);
    const earth=new THREE.Mesh(new THREE.SphereGeometry(RE/1000,32,32),new THREE.MeshPhongMaterial({color:0x1a4a8a,emissive:0x061218,shininess:15})); scene.add(earth);
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(RE/1000*1.025,32,32),new THREE.MeshBasicMaterial({color:0x2244ff,transparent:true,opacity:0.07,side:THREE.BackSide})));
    const eqPts=[]; for(let a=0;a<=360;a+=2){const r2=RE/1000*1.01;eqPts.push(new THREE.Vector3(r2*Math.cos(a*DEG),0,r2*Math.sin(a*DEG)));} scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(eqPts),new THREE.LineBasicMaterial({color:0x004488,opacity:0.4,transparent:true})));
    const sp2=new Float32Array(3000); for(let i=0;i<3000;i++) sp2[i]=(Math.random()-0.5)*300;
    const sg=new THREE.BufferGeometry(); sg.setAttribute('position',new THREE.BufferAttribute(sp2,3)); scene.add(new THREE.Points(sg,new THREE.PointsMaterial({color:0xffffff,size:0.07})));
    scene.add(new THREE.AmbientLight(0x334466,0.7)); const sun2=new THREE.DirectionalLight(0xffffff,1.1); sun2.position.set(20,10,10); scene.add(sun2);
    let drag=false,lastM={x:0,y:0},sph={theta:0.5,phi:1.1,r:15};
    ref.current.addEventListener('mousedown',e=>{drag=true;lastM={x:e.clientX,y:e.clientY};});
    window.addEventListener('mouseup',()=>{drag=false;});
    window.addEventListener('mousemove',e=>{if(!drag)return;sph.theta-=(e.clientX-lastM.x)*0.012;sph.phi=Math.max(0.1,Math.min(Math.PI-0.1,sph.phi+(e.clientY-lastM.y)*0.012));lastM={x:e.clientX,y:e.clientY};});
    ref.current.addEventListener('wheel',e=>{sph.r=Math.max(8,Math.min(60,sph.r+e.deltaY*0.02));e.preventDefault();},{passive:false});
    stateRef.current={renderer,scene,camera,earth,dynObjs:[],sph};
    updateScene();
    const animate=()=>{ animRef.current=requestAnimationFrame(animate); const{theta,phi,r}=stateRef.current.sph; camera.position.set(r*Math.sin(phi)*Math.sin(theta),r*Math.cos(phi),r*Math.sin(phi)*Math.cos(theta)); camera.lookAt(0,0,0); earth.rotation.y+=0.0008; renderer.render(scene,camera); };
    animate();
  }
  return(<div><canvas ref={ref} style={{width:'100%',height:300,borderRadius:10,border:'1px solid rgba(0,200,255,0.12)',display:'block',cursor:'grab'}}/><div style={{fontSize:8,color:'#335566',marginTop:4}}>drag to rotate · scroll to zoom</div></div>);
}

// ─────────────────────────────────────────────────────────────────────────────
// FILE TREE
// ─────────────────────────────────────────────────────────────────────────────
function FileTree({files,activeFile,onSelect,onNew,onDelete,onRename}){
  const [newName,setNewName]=useState(''),[showNew,setShowNew]=useState(false),[renaming,setRenaming]=useState(null),[renameVal,setRenameVal]=useState('');
  function buildTree(paths){ const t={}; paths.forEach(p=>{ const parts=p.split('/');let n=t; parts.forEach((part,i)=>{if(i===parts.length-1)n[part]={__file__:p};else{n[part]=n[part]||{};n=n[part];}}); }); return t; }
  function renderNode(node,prefix,depth){
    return Object.entries(node).sort(([a,av],[b,bv])=>{ const af=!!av.__file__,bf=!!bv.__file__; if(af!==bf)return af?1:-1; return a.localeCompare(b); }).map(([key,val])=>{
      if(key==='__file__') return null;
      const fp=prefix?`${prefix}/${key}`:key;
      if(val.__file__){ const isA=activeFile===val.__file__,isE=val.__file__==='main.sat';
        return(<div key={fp} onClick={()=>onSelect(val.__file__)} style={{display:'flex',alignItems:'center',gap:5,padding:'4px 6px',paddingLeft:10+depth*13,cursor:'pointer',borderRadius:3,margin:'1px 3px',background:isA?'rgba(0,150,255,0.16)':'transparent',color:isA?'#00ccff':isE?'#ffcc44':'#7799bb',fontSize:11,fontFamily:'monospace'}}
          onMouseEnter={e=>{if(!isA)e.currentTarget.style.background='rgba(0,100,200,0.08)';}} onMouseLeave={e=>{if(!isA)e.currentTarget.style.background='transparent';}}>
          {renaming===val.__file__?<input autoFocus value={renameVal} onChange={e=>setRenameVal(e.target.value)} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Enter'){onRename(val.__file__,renameVal);setRenaming(null);}if(e.key==='Escape')setRenaming(null);}} style={{flex:1,background:'rgba(0,20,50,0.9)',border:'1px solid #00aaff',color:'#a8d8f8',padding:'1px 5px',borderRadius:3,fontFamily:'monospace',fontSize:10}}/>
          :<><span style={{opacity:0.5,fontSize:9}}>{isE?'⚡':'📄'}</span><span style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{key}</span>{!isE&&<span style={{display:'flex',gap:1}} onClick={e=>e.stopPropagation()}><button onClick={()=>{setRenaming(val.__file__);setRenameVal(key);}} style={{background:'none',border:'none',color:'#446688',cursor:'pointer',fontSize:9,padding:'0 2px'}}>✏</button><button onClick={()=>{if(confirm(`Delete ${val.__file__}?`))onDelete(val.__file__);}} style={{background:'none',border:'none',color:'#884444',cursor:'pointer',fontSize:9,padding:'0 2px'}}>✕</button></span>}</>}
        </div>);
      }
      return(<div key={fp}><div style={{padding:'4px 6px 2px',paddingLeft:7+depth*13,fontSize:9,color:'#335566',fontFamily:'monospace',display:'flex',alignItems:'center',gap:4}}><span style={{opacity:0.5}}>📁</span><span style={{textTransform:'uppercase',letterSpacing:1}}>{key}</span></div>{renderNode(val,fp,depth+1)}</div>);
    });
  }
  return(<div style={{background:'rgba(0,5,16,0.97)',borderRight:'1px solid rgba(0,100,200,0.12)',width:185,display:'flex',flexDirection:'column',userSelect:'none',flexShrink:0}}>
    <div style={{padding:'7px 10px',borderBottom:'1px solid rgba(0,100,200,0.1)',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
      <span style={{fontSize:9,color:'#335566',letterSpacing:1.5,textTransform:'uppercase'}}>Explorer</span>
      <button onClick={()=>setShowNew(v=>!v)} style={{background:'rgba(0,100,200,0.15)',border:'1px solid rgba(0,150,255,0.2)',color:'#5588cc',width:18,height:18,borderRadius:3,cursor:'pointer',fontSize:13,lineHeight:1,padding:0,display:'flex',alignItems:'center',justifyContent:'center'}}>+</button>
    </div>
    {showNew&&<div style={{padding:'6px 8px',borderBottom:'1px solid rgba(0,100,200,0.1)',background:'rgba(0,12,30,0.8)'}}>
      <input autoFocus placeholder="path/file.sat" value={newName} onChange={e=>setNewName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&newName.trim()){onNew(newName.trim());setNewName('');setShowNew(false);}if(e.key==='Escape')setShowNew(false);}} style={{width:'100%',boxSizing:'border-box',background:'rgba(0,15,40,0.8)',border:'1px solid rgba(0,100,200,0.35)',color:'#a8d8f8',padding:'4px 7px',borderRadius:4,fontFamily:'monospace',fontSize:10}}/>
      <div style={{fontSize:8,color:'#335566',marginTop:2}}>Enter to create</div>
    </div>}
    <div style={{flex:1,overflow:'auto',paddingTop:3,paddingBottom:6}}>{renderNode(buildTree(Object.keys(files)),'',0)}</div>
    <div style={{padding:'5px 10px',borderTop:'1px solid rgba(0,100,200,0.07)',fontSize:8,color:'#1e3344'}}>{Object.keys(files).length} files</div>
  </div>);
}

// ─────────────────────────────────────────────────────────────────────────────
// EDITOR
// ─────────────────────────────────────────────────────────────────────────────
function SatEditor({value,onChange}){
  const taRef=useRef(null),lnRef=useRef(null);
  function syncScroll(){ if(lnRef.current&&taRef.current) lnRef.current.scrollTop=taRef.current.scrollTop; }
  const lineCount=(value.match(/\n/g)||[]).length+1;
  function onKeyDown(e){
    if(e.key==='Tab'){ e.preventDefault(); const ta=taRef.current,start=ta.selectionStart,end=ta.selectionEnd,nv=value.substring(0,start)+'  '+value.substring(end); ta.value=nv; ta.selectionStart=ta.selectionEnd=start+2; onChange(nv); }
  }
  return(<div style={{flex:1,display:'flex',overflow:'hidden',background:'#010b18'}}>
    <div ref={lnRef} style={{width:36,flexShrink:0,overflow:'hidden',background:'rgba(0,5,15,0.8)',borderRight:'1px solid rgba(0,100,200,0.1)',padding:'14px 0',boxSizing:'border-box',fontFamily:"'JetBrains Mono',monospace",fontSize:12,lineHeight:1.75,color:'#2a4055',textAlign:'right',userSelect:'none'}}>
      {Array.from({length:lineCount},(_,i)=><div key={i} style={{paddingRight:8}}>{i+1}</div>)}
    </div>
    <textarea ref={taRef} value={value} onChange={e=>onChange(e.target.value)} onScroll={syncScroll} onKeyDown={onKeyDown} spellCheck={false} style={{flex:1,background:'#010b18',color:'#a8d8f8',border:'none',outline:'none',resize:'none',fontFamily:"'JetBrains Mono',monospace",fontSize:12,lineHeight:1.75,padding:'14px',boxSizing:'border-box',tabSize:2}}/>
  </div>);
}

// ─────────────────────────────────────────────────────────────────────────────
// CSV EXPORT
// ─────────────────────────────────────────────────────────────────────────────
function exportCSV(histories,satNames){ const fields=['time','x','y','z','vx','vy','vz','alt','lat','lon','pitch','yaw','roll','fuel','temperature','sunlit']; const rows=[['satellite',...fields].join(',')]; histories.forEach((h,si)=>h.forEach(d=>rows.push([satNames[si],...fields.map(f=>(d[f]??'').toString().slice(0,12))].join(',')))); const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([rows.join('\n')],{type:'text/csv'})); a.download='satscript_sim.csv'; a.click(); }

// ─────────────────────────────────────────────────────────────────────────────
// DEFAULT FILES
// ─────────────────────────────────────────────────────────────────────────────
const DEFAULT_FILES = {
"main.sat":`# SatScript v4 — Full Mission Demo
import "modules/reaction_wheel.sat"
import "modules/thruster.sat"
import "modules/power_system.sat"
import "objects/command_handler.sat"

Config {
  drag: true
  j2: true
  moon: true
  sun: true
}

# Individual satellites
New Satellite "Alpha":
  altitude: 408
  inclination: 51.6
  raan: 0
  sensor_angle: 20

New Satellite "Beta":
  altitude: 550
  inclination: 97.6
  raan: 45

# Walker constellation
New Constellation "Micro":
  planes: 3
  sats_per_plane: 3
  altitude: 500
  inclination: 53
  sensor_angle: 25

# Ground Stations
New GroundStation "Houston":
  lat: 29.55
  lon: -95.09
  alt: 0.029
  min_elevation: 5
  freq_mhz: 437
  tx_power: 5

New GroundStation "Svalbard":
  lat: 78.23
  lon: 15.39
  alt: 0.04
  min_elevation: 3

# Hohmann maneuver
Plan Maneuver "RaiseAlpha":
  sat: "Alpha"
  type: "hohmann"
  target_alt: 500
  time: 0.3

Simulate(1)

send_message("Alpha", "attitude_correct", 0.1, {rpm: 100, side: 1})
send_message("Beta", "boost", 0.5, {deltav: 0.02})
uplink("Houston", "Alpha", "attitude_correct", 0.25, {rpm: 80, side: -1})
uplink("Svalbard", "Beta", "boost", 0.6, {deltav: 0.01})
`,

"modules/reaction_wheel.sat":`# Reaction Wheel — uses stdlib: clamp, lerp, randFloat, mean

New Module ReactionWheel:
  spin(rpm, side)
    let safe = clamp(rpm, 0, 500)
    let delta = safe * side * 0.001
    self.angle["yaw"]  += delta
    self.angle["roll"] += safe * 0.0003
    self.rpm = lerp(self.rpm, safe, 0.3)
    self.temp += abs(delta) * 0.1
    self.temp = clamp(self.temp, -20, 120)

  despin()
    self.rpm = lerp(self.rpm, 0, 0.05)
    self.angle["yaw"] += 0
`,

"modules/thruster.sat":`# Thruster — uses loops and emit()

New Module Thruster:
  burn(deltav)
    if self.fuel > 0:
      self.v[x] += deltav
      self.v[y] += deltav * sin(0.05)
      self.fuel -= abs(deltav) * 20
      self.burn_count += 1
      emit("burn_complete", deltav)
    self.fuel = clamp(self.fuel, 0, 100)

  burst(deltav, pulses)
    let i = 0
    while i < pulses:
      self.v[x] += deltav / pulses
      self.fuel -= abs(deltav / pulses) * 20
      i += 1
    self.fuel = clamp(self.fuel, 0, 100)

  retro(deltav)
    self.v[x] -= deltav
    self.fuel -= abs(deltav) * 20
    self.fuel = clamp(self.fuel, 0, 100)
`,

"modules/power_system.sat":`# Power System — uses range() loop

New Module PowerSystem:
  update(sunlit)
    if sunlit > 0:
      self.charge += 0.5
    self.charge -= 0.1
    self.charge = clamp(self.charge, 0, 100)

  draw(watts)
    self.charge -= watts * 0.01
    self.charge = clamp(self.charge, 0, 100)

  check_cells(n)
    let voltages = zeros(n)
    let i = 0
    for i in range(n):
      voltages[i] = 3.7 + randFloat(-0.1, 0.1)
    self.charge = clamp(mean(voltages) / 4.2 * 100, 0, 100)
`,

"objects/command_handler.sat":`# Command Handler

Create new object -> CommandHandler:
  add_event("attitude_correct", packet)
    ReactionWheel.spin(packet.rpm, packet.side)

  add_event("boost", packet)
    Thruster.burn(packet.deltav)

  add_event("burst_fire", packet)
    Thruster.burst(packet.deltav, packet.pulses)

  add_event("retro_burn", packet)
    Thruster.retro(packet.deltav)

  add_event("burn_complete", packet)
    PowerSystem.draw(50)

  add_event("power_check", packet)
    PowerSystem.check_cells(packet.n)
`,
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────────────────────────────────────
export default function SatSimIDE(){
  const [files,setFiles]=useState(()=>{ try{const s=localStorage.getItem(LS_KEY);return s?JSON.parse(s):DEFAULT_FILES;}catch{return DEFAULT_FILES;} });
  const [activeFile,setActiveFile]=useState('main.sat');
  const [openTabs,setOpenTabs]=useState(['main.sat']);
  const [result,setResult]=useState(null);
  const [error,setError]=useState(null);
  const [isRunning,setIsRunning]=useState(false);
  const [activeTab,setActiveTab]=useState('orbit2d');
  const [activeSat,setActiveSat]=useState(0);
  const [playhead,setPlayhead]=useState(1.0);
  const [isPlaying,setIsPlaying]=useState(false);
  const [playSpeed,setPlaySpeed]=useState(1);
  const [astView,setAstView]=useState(null);
  const [saved,setSaved]=useState(false);
  const [msgSat,setMsgSat]=useState('Alpha');
  const [msgEvent,setMsgEvent]=useState('attitude_correct');
  const [msgTime,setMsgTime]=useState('0.5');
  const [msgData,setMsgData]=useState('{"rpm":100,"side":1}');
  const playRef=useRef(null);

  useEffect(()=>{ if(!isPlaying||!result){cancelAnimationFrame(playRef.current);return;} const totalPts=result.histories[0]?.length||1000; const spf=playSpeed/totalPts*3; let last=null;
    function tick(ts){ if(!last)last=ts; const el=(ts-last)/1000;last=ts; setPlayhead(ph=>{ const n=ph+spf*el*60; if(n>=1.0){setIsPlaying(false);return 1.0;} return n; }); playRef.current=requestAnimationFrame(tick); }
    playRef.current=requestAnimationFrame(tick); return ()=>cancelAnimationFrame(playRef.current);
  },[isPlaying,playSpeed,result]);

  const stepBy=d=>{ if(!result)return; const tp=result.histories[0]?.length||1000; setPlayhead(ph=>Math.max(0,Math.min(1,ph+d/tp))); };
  const saveWorkspace=useCallback(()=>{ try{localStorage.setItem(LS_KEY,JSON.stringify(files));setSaved(true);setTimeout(()=>setSaved(false),1500);}catch{} },[files]);
  const loadDefault=()=>{ if(confirm('Reset workspace to defaults? This clears all saved files.')){
    // Clear all satscript keys (old and new) so no stale data persists
    ['satscript_v4','satscript_v4_r2'].forEach(k=>{ try{localStorage.removeItem(k);}catch{} });
    setFiles(DEFAULT_FILES);
    setResult(null); setAstView(null);
  }};
  const openFile=p=>{ setActiveFile(p); setOpenTabs(t=>t.includes(p)?t:[...t,p]); };
  const closeTab=(p,e)=>{ e.stopPropagation(); const n=openTabs.filter(t=>t!==p); setOpenTabs(n.length?n:['main.sat']); if(activeFile===p)setActiveFile(n[n.length-1]||'main.sat'); };
  const updateFile=(p,v)=>setFiles(f=>({...f,[p]:v}));
  const newFile=p=>{ if(!p.endsWith('.sat'))p+='.sat'; const nm=p.split('/').pop().replace('.sat',''); setFiles(f=>({...f,[p]:`# ${p}\n\nNew Module ${nm.charAt(0).toUpperCase()+nm.slice(1)}:\n  method(param)\n    self.v[x] += param\n`})); openFile(p); };
  const deleteFile=p=>{ if(p==='main.sat')return; setFiles(f=>{const n={...f};delete n[p];return n;}); setOpenTabs(t=>{const n=t.filter(x=>x!==p);return n.length?n:['main.sat'];}); if(activeFile===p)setActiveFile('main.sat'); };
  const renameFile=(old,nv)=>{ if(old==='main.sat'||!nv.trim())return; const dir=old.includes('/')?old.replace(/\/[^/]+$/,''):''; const np=(dir?`${dir}/`:'')+(!nv.endsWith('.sat')?nv+'.sat':nv); setFiles(f=>{const n={...f};n[np]=n[old];delete n[old];return n;}); setOpenTabs(t=>t.map(x=>x===old?np:x)); if(activeFile===old)setActiveFile(np); };

  const runSimulation=useCallback(()=>{
    setIsRunning(true); setError(null);
    setTimeout(()=>{ // let UI update first
      try{ const ast=compileSatScriptFS(files,'main.sat'); setAstView(ast); const rt=createRuntime(ast); const res=rt.simulate();
        if(res.simConfig.duration<0.01) { alert(`⚠️ Sim duration parsed as ${res.simConfig.duration}yr (expected 1yr). Your workspace has stale cached data.\n\nClick RESET to restore defaults and re-run.`); }
        setResult(res); setPlayhead(1.0); setActiveSat(0); }
      catch(e){ setError(e.message); } setIsRunning(false);
    },10);
  },[files]);

  const addMessage=()=>{ const tv=parseFloat(msgTime)||0; const line=`send_message("${msgSat}", "${msgEvent}", ${tv}, ${msgData})`; const src=files['main.sat']||''; const lines=src.split('\n'); const li=lines.reduce((a,l,i)=>l.trim().startsWith('send_message')?i:a,-1); const si=lines.findIndex(l=>l.trim().startsWith('Simulate')); lines.splice(li>=0?li+1:si>=0?si+1:3,0,line); updateFile('main.sat',lines.join('\n')); if(activeFile!=='main.sat')openFile('main.sat'); };

  const h=result?result.histories[activeSat]:null;
  const frameIdx=h?Math.min(Math.floor(playhead*(h.length-1)),h.length-1):0;
  const frameData=h?h[frameIdx]:null;
  const satNames=result?result.satNames:(astView?.satellites?.map(s=>s.name)||[]);

  const btnStyle={background:'rgba(0,100,200,0.12)',border:'1px solid rgba(0,150,255,0.2)',color:'#446688',padding:'3px 7px',borderRadius:4,cursor:'pointer',fontFamily:'monospace',fontSize:11,lineHeight:1};
  const statCard=(label,val,unit='',color='#00e5ff')=>(<div style={{background:'rgba(0,18,38,0.6)',border:`1px solid ${color}22`,borderRadius:6,padding:'6px 10px',minWidth:82}}>
    <div style={{fontSize:8,color:'#557799',fontFamily:'monospace',textTransform:'uppercase',letterSpacing:1}}>{label}</div>
    <div style={{fontSize:13,color,fontFamily:'monospace',fontWeight:700,marginTop:1}}>{typeof val==='number'?val.toFixed(3):val}{unit}</div>
  </div>);

  const TABS=['orbit2d','orbit3d','ground','coverage','contacts','maneuvers','conjunction','charts','telemetry','logs','ast'];

  return(<div style={{height:'100vh',background:'#030810',color:'#c8d8e8',fontFamily:"'JetBrains Mono',monospace",display:'flex',flexDirection:'column',overflow:'hidden'}}>
    {/* HEADER */}
    <div style={{background:'rgba(0,10,26,0.98)',borderBottom:'1px solid rgba(0,200,255,0.09)',padding:'8px 16px',display:'flex',alignItems:'center',gap:12,flexShrink:0}}>
      <svg width="20" height="20" viewBox="0 0 28 28"><circle cx="14" cy="14" r="4" fill="#00e5ff"/><ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5"/><ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5" transform="rotate(60 14 14)"/><ellipse cx="14" cy="14" rx="13" ry="5" fill="none" stroke="#0088cc" strokeWidth="1.5" transform="rotate(120 14 14)"/></svg>
      <span style={{fontSize:14,fontWeight:800,color:'#00e5ff',letterSpacing:2}}>SATSCRIPT</span>
      <span style={{fontSize:8,color:'#1e3a55',letterSpacing:1.5}}>v4.0 · FULL MISSION</span>
      <div style={{flex:1}}/>
      <button onClick={loadDefault} style={{...btnStyle}}>RESET</button>
      <button onClick={saveWorkspace} style={{...btnStyle,background:saved?'rgba(0,200,100,0.15)':'rgba(0,100,200,0.12)',border:`1px solid ${saved?'rgba(0,200,100,0.4)':'rgba(0,150,255,0.2)'}`,color:saved?'#00cc88':'#5588cc'}}>{saved?'✓ SAVED':'SAVE'}</button>
      {result&&<button onClick={()=>exportCSV(result.histories,result.satNames)} style={{...btnStyle,color:'#aa8822',borderColor:'rgba(200,160,0,0.25)'}}>⬇ CSV</button>}
      <button onClick={runSimulation} disabled={isRunning} style={{background:isRunning?'rgba(0,200,100,0.06)':'rgba(0,200,100,0.14)',border:'1px solid rgba(0,200,100,0.4)',color:'#00cc88',padding:'6px 14px',borderRadius:5,cursor:'pointer',fontFamily:'monospace',fontWeight:700,fontSize:10,letterSpacing:1}}>{isRunning?'⟳ RUNNING...':'▶ RUN'}</button>
    </div>

    <div style={{display:'flex',flex:1,minHeight:0}}>
      <FileTree files={files} activeFile={activeFile} onSelect={openFile} onNew={newFile} onDelete={deleteFile} onRename={renameFile}/>
      {/* EDITOR */}
      <div style={{width:'35%',display:'flex',flexDirection:'column',borderRight:'1px solid rgba(0,100,200,0.1)',minWidth:0}}>
        <div style={{display:'flex',background:'rgba(0,5,16,0.95)',borderBottom:'1px solid rgba(0,100,200,0.09)',overflowX:'auto',flexShrink:0,minHeight:30}}>
          {openTabs.map(tab=>(<div key={tab} onClick={()=>setActiveFile(tab)} style={{display:'flex',alignItems:'center',gap:4,padding:'5px 9px',cursor:'pointer',whiteSpace:'nowrap',flexShrink:0,borderBottom:activeFile===tab?'2px solid #00aaff':'2px solid transparent',background:activeFile===tab?'rgba(0,100,200,0.09)':'transparent',color:activeFile===tab?'#00ccff':'#446688',fontSize:10,fontFamily:'monospace'}}>
            <span style={{opacity:0.4,fontSize:8}}>{tab==='main.sat'?'⚡':'📄'}</span><span>{tab.split('/').pop()}</span><span onClick={e=>closeTab(tab,e)} style={{opacity:0.4,fontSize:9,cursor:'pointer',lineHeight:1}}>✕</span>
          </div>))}
        </div>
        {activeFile!=='main.sat'&&!((files['main.sat']||'').includes(`"${activeFile}"`))&&(
          <div style={{padding:'3px 10px',background:'rgba(80,60,0,0.1)',borderBottom:'1px solid rgba(150,120,0,0.12)',fontSize:8,color:'#886622',cursor:'pointer',display:'flex',justifyContent:'space-between'}} onClick={()=>{updateFile('main.sat',`import "${activeFile}"\n`+(files['main.sat']||''));openFile('main.sat');}}>
            <span>Not imported in main.sat</span><span style={{color:'#aa8822'}}>+ click to add import →</span>
          </div>
        )}
        <div style={{padding:'3px 10px',background:'rgba(0,5,15,0.6)',borderBottom:'1px solid rgba(0,100,200,0.06)',fontSize:8,color:'#2a4055'}}>
          {activeFile.split('/').map((p,i,a)=><span key={i}>{i>0&&<span style={{margin:'0 3px',opacity:0.3}}>/</span>}<span style={{color:i===a.length-1?'#446688':'#2a4055'}}>{p}</span></span>)}
        </div>
        <SatEditor value={files[activeFile]||''} onChange={v=>updateFile(activeFile,v)}/>
        {/* Message injector */}
        <div style={{background:'rgba(0,5,18,0.97)',borderTop:'1px solid rgba(0,100,200,0.09)',padding:9,flexShrink:0}}>
          <div style={{fontSize:8,color:'#446688',letterSpacing:1.5,marginBottom:6,textTransform:'uppercase'}}>⚡ Inject → main.sat</div>
          <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
            <input value={msgSat} onChange={e=>setMsgSat(e.target.value)} placeholder="sat" style={{width:60,background:'rgba(0,12,35,0.8)',border:'1px solid rgba(0,100,200,0.22)',color:'#a8d8f8',padding:'4px 6px',borderRadius:4,fontFamily:'monospace',fontSize:10}}/>
            <input value={msgEvent} onChange={e=>setMsgEvent(e.target.value)} placeholder="event" style={{flex:1,minWidth:70,background:'rgba(0,12,35,0.8)',border:'1px solid rgba(0,100,200,0.22)',color:'#a8d8f8',padding:'4px 6px',borderRadius:4,fontFamily:'monospace',fontSize:10}}/>
            <input value={msgTime} onChange={e=>setMsgTime(e.target.value)} placeholder="t(yr)" style={{width:48,background:'rgba(0,12,35,0.8)',border:'1px solid rgba(0,100,200,0.22)',color:'#a8d8f8',padding:'4px 6px',borderRadius:4,fontFamily:'monospace',fontSize:10}}/>
            <input value={msgData} onChange={e=>setMsgData(e.target.value)} placeholder='{"key":val}' style={{flex:2,minWidth:90,background:'rgba(0,12,35,0.8)',border:'1px solid rgba(0,100,200,0.22)',color:'#a8d8f8',padding:'4px 6px',borderRadius:4,fontFamily:'monospace',fontSize:10}}/>
            <button onClick={addMessage} style={{...btnStyle,color:'#66aaff'}}>+ADD</button>
          </div>
        </div>
      </div>

      {/* OUTPUT */}
      <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden',minWidth:0}}>
        {error&&<div style={{background:'rgba(160,0,0,0.1)',borderBottom:'1px solid rgba(255,0,0,0.18)',color:'#ff6666',padding:'6px 12px',fontSize:10,flexShrink:0}}>⚠ {error}</div>}
        {!result?(<div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:10,color:'#152535'}}>
          <svg width="44" height="44" viewBox="0 0 60 60" opacity="0.18"><circle cx="30" cy="30" r="8" fill="#00e5ff"/><ellipse cx="30" cy="30" rx="28" ry="10" fill="none" stroke="#00e5ff" strokeWidth="2"/><ellipse cx="30" cy="30" rx="28" ry="10" fill="none" stroke="#00e5ff" strokeWidth="2" transform="rotate(60 30 30)"/></svg>
          <div style={{fontSize:10,letterSpacing:2}}>PRESS ▶ RUN</div>
        </div>):(
          <>
            {/* Output tabs */}
            <div style={{display:'flex',background:'rgba(0,5,16,0.95)',borderBottom:'1px solid rgba(0,100,200,0.09)',flexShrink:0,alignItems:'center',overflowX:'auto'}}>
              {TABS.map(tab=>(<button key={tab} onClick={()=>setActiveTab(tab)} style={{background:activeTab===tab?'rgba(0,150,255,0.09)':'transparent',border:'none',borderBottom:activeTab===tab?'2px solid #00aaff':'2px solid transparent',color:activeTab===tab?'#00ccff':'#446688',padding:'6px 9px',cursor:'pointer',fontFamily:'monospace',fontSize:8,letterSpacing:1,textTransform:'uppercase',whiteSpace:'nowrap',flexShrink:0}}>{tab}</button>))}
              <div style={{flex:1}}/>
              <div style={{display:'flex',gap:3,padding:'0 6px'}}>
                {result.satNames.slice(0,6).map((n,i)=>(<button key={n} onClick={()=>setActiveSat(i)} style={{background:activeSat===i?`${SAT_COLORS[i%SAT_COLORS.length]}22`:'transparent',border:`1px solid ${activeSat===i?SAT_COLORS[i%SAT_COLORS.length]+'66':'rgba(0,100,200,0.15)'}`,color:activeSat===i?SAT_COLORS[i%SAT_COLORS.length]:'#446688',padding:'2px 6px',borderRadius:3,cursor:'pointer',fontFamily:'monospace',fontSize:8}}>{n}</button>))}
                {result.satNames.length>6&&<span style={{fontSize:8,color:'#335566',alignSelf:'center'}}>+{result.satNames.length-6}</span>}
              </div>
            </div>
            {/* Timeline */}
            <div style={{padding:'5px 10px',background:'rgba(0,4,12,0.6)',borderBottom:'1px solid rgba(0,100,200,0.06)',display:'flex',alignItems:'center',gap:6,flexShrink:0}}>
              <button onClick={()=>{setIsPlaying(false);setPlayhead(0);}} style={btnStyle}>⏮</button>
              <button onClick={()=>{setIsPlaying(false);stepBy(-1);}} style={btnStyle}>◀</button>
              <button onClick={()=>{if(playhead>=1.0)setPlayhead(0);setIsPlaying(p=>!p);}} style={{...btnStyle,minWidth:28,background:isPlaying?'rgba(0,200,100,0.2)':'rgba(0,100,200,0.18)',border:`1px solid ${isPlaying?'rgba(0,200,100,0.5)':'rgba(0,150,255,0.3)'}`,color:isPlaying?'#00cc88':'#66aaff',fontWeight:700}}>{isPlaying?'⏸':'▶'}</button>
              <button onClick={()=>{setIsPlaying(false);stepBy(1);}} style={btnStyle}>▶</button>
              <button onClick={()=>{setIsPlaying(false);setPlayhead(1.0);}} style={btnStyle}>⏭</button>
              <input type="range" min="0" max="1" step="0.0001" value={playhead} onChange={e=>{setIsPlaying(false);setPlayhead(parseFloat(e.target.value));}} style={{flex:1,accentColor:'#00aaff'}}/>
              <select value={playSpeed} onChange={e=>setPlaySpeed(Number(e.target.value))} style={{background:'rgba(0,10,30,0.9)',border:'1px solid rgba(0,100,200,0.25)',color:'#5588cc',padding:'2px 4px',borderRadius:3,fontFamily:'monospace',fontSize:9,cursor:'pointer'}}>
                {[0.25,0.5,1,2,4,8].map(s=><option key={s} value={s}>{s}×</option>)}
              </select>
              <span style={{fontSize:9,color:'#00ccff',minWidth:70,textAlign:'right',fontFamily:'monospace'}}>T={frameData?frameData.time.toFixed(3):'0.000'}yr</span>
            </div>
            {/* Stat strip */}
            {frameData&&(<div style={{display:'flex',gap:4,padding:'5px 8px',flexWrap:'wrap',background:'rgba(0,3,10,0.4)',borderBottom:'1px solid rgba(0,100,200,0.06)',flexShrink:0}}>
              <div style={{fontSize:9,color:SAT_COLORS[activeSat%SAT_COLORS.length],fontFamily:'monospace',alignSelf:'center',marginRight:4,fontWeight:700}}>{result.satNames[activeSat]}</div>
              {statCard('ALT',frameData.alt,' km','#ffaa00')}{statCard('VX',frameData.vx,' km/s','#00ff99')}{statCard('YAW',frameData.yaw,'°','#aa66ff')}{statCard('FUEL',frameData.fuel,'%','#ff6644')}{statCard('PWR',frameData.power,'%','#44ffcc')}{statCard('TEMP',frameData.temperature,'°C','#ff8844')}{statCard('LAT',frameData.lat,'°','#00ccff')}
              <div style={{background:`rgba(${frameData.sunlit?'0,200,100':'100,100,100'},0.12)`,border:`1px solid rgba(${frameData.sunlit?'0,200,100':'100,100,100'},0.25)`,borderRadius:6,padding:'6px 10px',minWidth:60,textAlign:'center'}}>
                <div style={{fontSize:8,color:'#557799',fontFamily:'monospace',textTransform:'uppercase',letterSpacing:1}}>SUNLIT</div>
                <div style={{fontSize:13,color:frameData.sunlit?'#ffcc44':'#446688',fontWeight:700}}>{frameData.sunlit?'☀':'🌑'}</div>
              </div>
            </div>)}

            <div style={{flex:1,overflow:'auto',padding:12}}>
              {/* ORBIT 2D */}
              {activeTab==='orbit2d'&&(<div style={{display:'flex',gap:16,flexWrap:'wrap'}}>
                <OrbitCanvas2D histories={result.histories.map(h=>h)} satNames={result.satNames} satDefs={result.satDefs} playhead={playhead} groundStations={result.groundStations}/>
                <div style={{flex:1,minWidth:160}}>
                  <div style={{fontSize:8,color:'#446688',marginBottom:8,letterSpacing:1.5,textTransform:'uppercase'}}>Attitude — {result.satNames[activeSat]}</div>
                  {h&&['pitch','yaw','roll'].map((a,i)=>(<MiniChart key={a} data={h.slice(0,Math.floor(playhead*h.length)+1)} field={a} color={['#ff6644','#00ccff','#aa44ff'][i]} label={a} unit="°"/>))}
                  <div style={{fontSize:8,color:'#446688',marginTop:8,marginBottom:5,letterSpacing:1.5,textTransform:'uppercase'}}>Scheduled Events</div>
                  {astView?.simConfig?.messages?.map((msg,i)=>(<div key={i} style={{padding:'2px 6px',marginBottom:2,borderRadius:3,fontSize:9,fontFamily:'monospace',background:msg.time<=(frameData?.time||0)?'rgba(0,200,100,0.07)':'rgba(0,40,80,0.1)',color:msg.time<=(frameData?.time||0)?'#00cc88':'#446688',border:`1px solid ${msg.time<=(frameData?.time||0)?'rgba(0,200,100,0.18)':'rgba(0,100,200,0.1)'}`}}>
                    {msg.time<=(frameData?.time||0)?'✓':'○'} T={msg.time}y [{msg.sat}] "{msg.event}"
                  </div>))}
                </div>
              </div>)}
              {/* ORBIT 3D */}
              {activeTab==='orbit3d'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:6,letterSpacing:1.5,textTransform:'uppercase'}}>3D View — drag · scroll to zoom · velocity arrows shown</div>
                <OrbitCanvas3D histories={result.histories} satNames={result.satNames} satDefs={result.satDefs} playhead={playhead} groundStations={result.groundStations}/>
                <div style={{display:'flex',gap:8,marginTop:8,flexWrap:'wrap'}}>
                  {result.satNames.map((n,i)=>(<div key={n} style={{display:'flex',alignItems:'center',gap:5,fontSize:9,fontFamily:'monospace',color:SAT_COLORS[i%SAT_COLORS.length]}}><div style={{width:10,height:3,background:SAT_COLORS[i%SAT_COLORS.length],borderRadius:2}}/>{n}</div>))}
                </div>
              </div>)}
              {/* GROUND */}
              {activeTab==='ground'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:6,letterSpacing:1.5,textTransform:'uppercase'}}>Ground Track — dashed = visibility footprint · green heatmap = sensor coverage</div>
                <GroundTrack histories={result.histories} satNames={result.satNames} satDefs={result.satDefs} playhead={playhead} groundStations={result.groundStations} covGrid={result.covGrid} covTotal={result.covTotal}/>
                <div style={{marginTop:8,display:'grid',gridTemplateColumns:'1fr 1fr',gap:6}}>
                  {result.satNames.slice(0,4).map((n,i)=>{ const ld=result.histories[i]?.[Math.floor(playhead*(result.histories[i].length-1))]; return ld?(<div key={n} style={{background:'rgba(0,8,20,0.5)',borderRadius:5,padding:'6px 8px',border:`1px solid ${SAT_COLORS[i%SAT_COLORS.length]}22`}}>
                    <div style={{fontSize:9,color:SAT_COLORS[i%SAT_COLORS.length],fontWeight:700,marginBottom:3}}>{n}</div>
                    <div style={{fontSize:8,color:'#5577aa',fontFamily:'monospace'}}>LAT:{ld.lat.toFixed(1)}° LON:{ld.lon.toFixed(1)}° ALT:{ld.alt.toFixed(0)}km</div>
                    {result.groundStations?.map((gs,gi)=>{ const los=ld.losData?.[gs.name]; if(!los) return null; const vis=los.visible&&los.elevDeg>=(gs.minElevDeg||5); return(<div key={gs.name} style={{fontSize:8,color:vis?'#00cc88':'#334455',marginTop:1}}>{vis?'📡':'○'} {gs.name}{vis?` el=${los.elevDeg.toFixed(1)}° ${los.linkOk?`SNR=${los.snrDb.toFixed(0)}dB`:'no link'}`:''}</div>); })}
                  </div>):null; })}
                </div>
              </div>)}
              {/* COVERAGE */}
              {activeTab==='coverage'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:8,letterSpacing:1.5,textTransform:'uppercase'}}>Global Coverage Heatmap — satellites with sensor_angle defined</div>
                {result.covGrid&&(<div>
                  <svg width="540" height="270" style={{display:'block',borderRadius:8,border:'1px solid rgba(0,150,200,0.15)',background:'#061824'}}>
                    {result.covGrid.map((row,ri)=>row.map((cnt,ci)=>{ const t=result.covTotal[ri][ci]; if(!t) return null; const frac=Math.min(1,cnt/t*12); return(<rect key={`${ri}_${ci}`} x={ci*15} y={ri*15} width={15} height={15} fill={`rgba(0,200,100,${frac*0.8})`}/>); }))}
                    {/* Grid lines */}
                    {[0,6,12,18,24,30,36].map(i=><line key={`v${i}`} x1={i*15} y1={0} x2={i*15} y2={270} stroke="rgba(0,80,120,0.3)" strokeWidth="0.5"/>)}
                    {[0,3,6,9,12,15,18].map(i=><line key={`h${i}`} x1={0} y1={i*15} x2={540} y2={i*15} stroke="rgba(0,80,120,0.3)" strokeWidth="0.5"/>)}
                    <line x1={0} y1={135} x2={540} y2={135} stroke="rgba(0,150,200,0.4)" strokeWidth="1"/>
                    <text x={2} y={10} fill="rgba(0,150,200,0.6)" fontSize={8} fontFamily="monospace">90°N</text>
                    <text x={2} y={138} fill="rgba(0,150,200,0.6)" fontSize={8} fontFamily="monospace">EQ</text>
                    <text x={2} y={266} fill="rgba(0,150,200,0.6)" fontSize={8} fontFamily="monospace">90°S</text>
                  </svg>
                  <div style={{marginTop:8,fontSize:9,color:'#446688',fontFamily:'monospace'}}>
                    {(()=>{ const total=result.covGrid.flat().length; const covered=result.covGrid.flat().filter((v,i)=>v>0&&result.covTotal.flat()[i]>0).length; return `Coverage: ${(covered/total*100).toFixed(1)}% of grid cells observed at least once`; })()}
                  </div>
                  <div style={{display:'flex',alignItems:'center',gap:6,marginTop:4}}>
                    <span style={{fontSize:8,color:'#446688'}}>0%</span>
                    <svg width={120} height={10}>{Array.from({length:12},(_,i)=><rect key={i} x={i*10} y={0} width={10} height={10} fill={`rgba(0,200,100,${(i+1)/12*0.8})`}/>)}</svg>
                    <span style={{fontSize:8,color:'#446688'}}>100% visit freq</span>
                  </div>
                </div>)}
                {!result.covGrid?.flat().some(v=>v>0)&&<div style={{color:'#1e3344',fontSize:11,padding:20}}>No sensor footprints. Add <code style={{fontSize:10,color:'#334455'}}>sensor_angle: 25</code> to a satellite or constellation.</div>}
              </div>)}
              {/* CONTACTS */}
              {activeTab==='contacts'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:10,letterSpacing:1.5,textTransform:'uppercase'}}>Contact Windows & Link Budget</div>
                {result.uplinks?.length>0&&(<div style={{marginBottom:12}}>
                  <div style={{fontSize:8,color:'#aa6600',marginBottom:6,letterSpacing:1,textTransform:'uppercase'}}>⚡ Scheduled Uplinks</div>
                  {result.uplinks.map((ul,i)=>{ const ok=ul._result?.visible; return(<div key={i} style={{display:'flex',alignItems:'center',gap:8,padding:'5px 8px',borderRadius:5,marginBottom:4,background:ok?'rgba(0,180,80,0.07)':'rgba(180,40,0,0.07)',border:`1px solid ${ok?'rgba(0,180,80,0.2)':'rgba(180,40,0,0.2)'}`}}>
                    <span>{ok?'✅':'🚫'}</span>
                    <div style={{flex:1}}>
                      <div style={{fontSize:9,fontFamily:'monospace',color:ok?'#00cc88':'#cc4422'}}><span style={{color:'#ffaa44'}}>{ul.station}</span>→<span style={{color:SAT_COLORS[result.satNames.indexOf(ul.sat)%SAT_COLORS.length]}}>{ul.sat}</span> "{ul.event}" @T={ul.time}yr</div>
                      {ul._result&&<div style={{fontSize:8,color:'#556677'}}>{ok?`el=${ul._result.elevDeg.toFixed(1)}° range=${ul._result.rangeKm.toFixed(0)}km delay=${ul._result.delayMs.toFixed(0)}ms`:'Not in view'}</div>}
                    </div>
                  </div>); })}
                </div>)}
                {result.groundStations?.map((gs,gi)=>(<div key={gs.name} style={{marginBottom:12}}>
                  <div style={{fontSize:9,color:'#ffcc44',fontFamily:'monospace',fontWeight:700,marginBottom:5,display:'flex',gap:6,alignItems:'center'}}>
                    📡 {gs.name}<span style={{fontSize:8,color:'#446688',fontWeight:400}}>lat={gs.lat}° lon={gs.lon}°</span>
                    <span style={{marginLeft:'auto',fontSize:8,color:'#334455'}}>{result.contactWindows[gi]?.reduce((s,w)=>s+w.length,0)||0} total passes</span>
                  </div>
                  {result.satNames.map((sn,si)=>{ const wins=result.contactWindows[gi]?.[si]||[]; const totalMin=wins.reduce((s,w)=>(s+(w.end-w.start)*365.25*24*60),0);
                    return(<div key={sn} style={{marginBottom:6,paddingLeft:10}}>
                      <div style={{fontSize:8,color:SAT_COLORS[si%SAT_COLORS.length],marginBottom:3,display:'flex',gap:8}}>
                        <span>{sn}</span><span style={{color:'#446688'}}>{wins.length} passes · {totalMin.toFixed(0)}min total</span>
                        {wins.length>0&&<span style={{color:'#336655'}}>max SNR:{Math.max(...wins.map(w=>w.maxSnr||0)).toFixed(0)}dB</span>}
                      </div>
                      <div style={{height:12,background:'rgba(0,5,15,0.6)',borderRadius:3,border:'1px solid rgba(0,100,200,0.1)',position:'relative',overflow:'hidden',marginBottom:3}}>
                        {wins.map((w,wi)=>{ const dur=result.simConfig.duration,isNow=frameData&&w.start<=frameData.time&&w.end>=frameData.time;
                          return <div key={wi} style={{position:'absolute',top:1,height:10,left:`${(w.start/dur)*100}%`,width:`${Math.max(0.3,(w.end-w.start)/dur*100)}%`,borderRadius:2,background:isNow?SAT_COLORS[si%SAT_COLORS.length]:SAT_COLORS[si%SAT_COLORS.length]+'66',boxShadow:isNow?`0 0 4px ${SAT_COLORS[si%SAT_COLORS.length]}`:'none'}} title={`${((w.end-w.start)*365.25*24*60).toFixed(1)}min`}/>; })}
                        <div style={{position:'absolute',top:0,bottom:0,width:1,background:'rgba(255,255,255,0.5)',left:`${playhead*100}%`}}/>
                      </div>
                    </div>);
                  })}
                </div>))}
              </div>)}
              {/* MANEUVERS */}
              {activeTab==='maneuvers'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:10,letterSpacing:1.5,textTransform:'uppercase'}}>Planned Maneuvers (Hohmann Transfers)</div>
                {result.plannedBurns?.length>0?result.plannedBurns.map((b,i)=>{ const si=result.satNames.indexOf(result.satDefs[b.satIdx]?.name); const col=SAT_COLORS[si%SAT_COLORS.length];
                  return(<div key={i} style={{marginBottom:10,background:'rgba(0,8,24,0.6)',borderRadius:8,border:`1px solid ${col}22`,padding:'10px 14px'}}>
                    <div style={{fontSize:11,color:col,fontWeight:700,marginBottom:6}}>"{b.name}" — {result.satDefs[b.satIdx]?.name}</div>
                    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(120px,1fr))',gap:8}}>
                      {[['Δv₁',b.dv1.toFixed(4),'km/s','#ffaa00'],['Δv₂',b.dv2.toFixed(4),'km/s','#ffaa00'],['Δv total',(Math.abs(b.dv1)+Math.abs(b.dv2)).toFixed(4),'km/s','#ff6644'],['ToF',((b.t2-b.t1)*YR/60).toFixed(1),'min','#44aaff'],['Burn 1','T='+b.t1.toFixed(3),'yr',col],['Burn 2','T='+b.t2.toFixed(3),'yr',col]].map(([l,v,u,c])=>(<div key={l} style={{background:'rgba(0,5,15,0.5)',borderRadius:5,padding:'5px 8px',border:`1px solid ${c}22`}}><div style={{fontSize:8,color:'#446688',textTransform:'uppercase',letterSpacing:1}}>{l}</div><div style={{fontSize:13,color:c,fontWeight:700,fontFamily:'monospace'}}>{v}{u}</div></div>))}
                    </div>
                    {/* Timeline markers */}
                    <div style={{height:12,background:'rgba(0,5,15,0.6)',borderRadius:3,border:'1px solid rgba(0,100,200,0.1)',position:'relative',overflow:'hidden',marginTop:8}}>
                      {[b.t1,b.t2].map((bt,bi)=>(<div key={bi} style={{position:'absolute',top:0,bottom:0,width:3,background:col,left:`${(bt/result.simConfig.duration)*100}%`,borderRadius:1}} title={`Burn ${bi+1}`}/>))}
                      <div style={{position:'absolute',top:0,bottom:0,width:1,background:'rgba(255,255,255,0.5)',left:`${playhead*100}%`}}/>
                    </div>
                  </div>);
                }):<div style={{color:'#1e3344',fontSize:11,padding:20}}>No maneuvers planned. Add to main.sat:<br/><code style={{fontSize:10,color:'#334455'}}>Plan Maneuver "Raise":<br/>{'  '}sat: "Alpha"<br/>{'  '}type: "hohmann"<br/>{'  '}target_alt: 600<br/>{'  '}time: 0.3</code></div>}
              </div>)}
              {/* CONJUNCTION */}
              {activeTab==='conjunction'&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:10,letterSpacing:1.5,textTransform:'uppercase'}}>Conjunction Events (&lt;50km close approach)</div>
                {result.conjunctions?.length>0?result.conjunctions.map((c,i)=>(<div key={i} style={{display:'flex',gap:10,padding:'6px 10px',borderRadius:5,marginBottom:4,background:'rgba(180,60,0,0.08)',border:'1px solid rgba(255,100,0,0.2)'}}>
                  <span style={{fontSize:11}}>⚠</span>
                  <div><div style={{fontSize:9,fontFamily:'monospace',color:'#ff8844'}}>{c.sat1} ↔ {c.sat2}</div><div style={{fontSize:8,color:'#556677'}}>T={c.time.toFixed(3)}yr · d={c.distKm.toFixed(1)}km</div></div>
                </div>)):<div style={{color:'#1e3344',fontSize:11,padding:20}}>No close approaches detected (&lt;50km threshold).</div>}
              </div>)}
              {/* CHARTS */}
              {activeTab==='charts'&&h&&(<div>
                <div style={{display:'flex',gap:5,marginBottom:8,flexWrap:'wrap'}}>
                  {result.satNames.map((n,i)=>(<button key={n} onClick={()=>setActiveSat(i)} style={{background:activeSat===i?`${SAT_COLORS[i%SAT_COLORS.length]}22`:'transparent',border:`1px solid ${SAT_COLORS[i%SAT_COLORS.length]}44`,color:SAT_COLORS[i%SAT_COLORS.length],padding:'2px 7px',borderRadius:3,cursor:'pointer',fontFamily:'monospace',fontSize:8}}>{n}</button>))}
                </div>
                <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                  {[{f:'alt',l:'Altitude',c:'#ffaa00',u:'km'},{f:'vx',l:'Vel X',c:'#00ff99',u:'km/s'},{f:'yaw',l:'Yaw',c:'#aa44ff',u:'°'},{f:'fuel',l:'Fuel',c:'#ff6644',u:'%'},{f:'power',l:'Power',c:'#44ffcc',u:'%'},{f:'temperature',l:'Temp',c:'#ff4488',u:'°C'},{f:'lat',l:'Latitude',c:'#00ccff',u:'°'},{f:'sunlit',l:'Sunlit',c:'#ffcc44',u:''}].map(({f,l,c,u})=>(<div key={f} style={{background:'rgba(0,5,18,0.5)',borderRadius:6,padding:8,border:'1px solid rgba(0,100,200,0.07)'}}><MiniChart data={h.slice(0,Math.floor(playhead*h.length)+1)} field={f} color={c} label={l} unit={u}/></div>))}
                </div>
              </div>)}
              {/* TELEMETRY */}
              {activeTab==='telemetry'&&frameData&&(<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(145px,1fr))',gap:7}}>
                {Object.entries(frameData).filter(([k])=>k!=='losData').map(([k,v])=>(<div key={k} style={{background:'rgba(0,8,24,0.7)',borderRadius:5,padding:9,border:'1px solid rgba(0,100,200,0.09)'}}><div style={{fontSize:8,color:'#446688',letterSpacing:1,textTransform:'uppercase',marginBottom:2}}>{k}</div><div style={{fontSize:13,color:'#00e5ff',fontWeight:700}}>{typeof v==='number'?v.toFixed(4):String(v)}</div></div>))}
                {frameData.losData&&Object.entries(frameData.losData).map(([gsName,los])=>(<div key={`los_${gsName}`} style={{background:'rgba(0,8,24,0.7)',borderRadius:5,padding:9,border:`1px solid rgba(${los.visible?'0,180,80':'100,40,0'},0.2)`}}><div style={{fontSize:8,color:'#446688',textTransform:'uppercase',marginBottom:2}}>📡 {gsName}</div><div style={{fontSize:11,color:los.visible?'#00cc88':'#446655',fontWeight:700}}>{los.visible?'IN VIEW':'NO CONTACT'}</div><div style={{fontSize:8,color:'#446688',fontFamily:'monospace'}}>el={los.elevDeg.toFixed(1)}° {los.rangeKm.toFixed(0)}km{los.linkOk!==undefined?` SNR=${los.snrDb?.toFixed(0)}dB`:''}</div></div>))}
              </div>)}
              {/* LOGS */}
              {activeTab==='logs'&&(<div style={{background:'rgba(0,3,12,0.8)',borderRadius:6,padding:10,border:'1px solid rgba(0,100,200,0.07)'}}><div style={{fontSize:8,color:'#446688',marginBottom:6,letterSpacing:1.5}}>RUNTIME LOGS — {result.logs.length} entries</div>{result.logs.length===0?<div style={{color:'#1e3344',fontSize:11}}>No events logged.</div>:result.logs.map((log,i)=>(<div key={i} style={{fontSize:10,color:log.includes('ERR')?'#ff6666':log.includes('WARN')?'#ffaa44':log.includes('PLAN')?'#aa66ff':log.includes('BURN')?'#ffaa00':log.includes('CONJUNCTION')?'#ff4444':log.includes('AOS')?'#44ff88':log.includes('LOS:')?'#448866':'#88ddaa',marginBottom:2,lineHeight:1.6,fontFamily:'monospace'}}>{log}</div>))}</div>)}
              {/* AST */}
              {activeTab==='ast'&&astView&&(<div>
                <div style={{fontSize:8,color:'#446688',marginBottom:8,letterSpacing:1.5}}>{astView.resolvedFiles?.length} files · {astView.satellites?.length} sats · {astView.groundStations?.length} stations · {Object.keys(astView.modules).length} modules</div>
                {[['SATS','#ffcc44',astView.satellites?.map(s=>`${s.name} alt=${s.altitude}km inc=${s.inclination}° raan=${s.raan}° sensor=${s.sensorHalfAngleDeg}°`)],['GROUND STATIONS','#ffaa44',astView.groundStations?.map(g=>`📡 ${g.name} ${g.lat}°,${g.lon}°`)],['MANEUVERS','#aa66ff',astView.simConfig?.maneuvers?.map(m=>`"${m.name}" ${m.sat} →${m.targetAlt}km @T=${m.time}yr`)]].map(([title,color,items])=>items?.length>0&&(<div key={title} style={{marginBottom:8,background:'rgba(0,8,20,0.5)',borderRadius:6,border:`1px solid ${color}22`,overflow:'hidden'}}><div style={{padding:'4px 10px',background:`rgba(${color==='#ffcc44'?'255,200,0':color==='#ffaa44'?'255,170,0':'170,100,255'},0.06)`,color,fontSize:9,fontWeight:700}}>{title}</div>{items.map((s,i)=>(<div key={i} style={{padding:'3px 10px',borderTop:`1px solid rgba(100,80,0,0.1)`,fontSize:9,fontFamily:'monospace',color:'#8899aa'}}>{s}</div>))}</div>))}
                {Object.entries(astView.modules).map(([name,mod])=>(<div key={name} style={{marginBottom:6,background:'rgba(0,8,20,0.5)',borderRadius:6,border:'1px solid rgba(0,100,200,0.12)',overflow:'hidden'}}><div style={{padding:'4px 10px',background:'rgba(0,100,200,0.06)',color:'#00aaff',fontSize:9,fontWeight:700}}>MODULE: {name}</div>{Object.entries(mod.methods).map(([m,body])=>(<div key={m} style={{padding:'3px 10px',borderTop:'1px solid rgba(0,50,100,0.1)'}}><div style={{fontSize:8,color:'#5577aa',marginBottom:1}}>⟶ {m}()</div><pre style={{fontSize:9,color:'#3a4f66',margin:0,whiteSpace:'pre-wrap'}}>{body.trim()}</pre></div>))}</div>))}
              </div>)}
            </div>
          </>
        )}
      </div>
    </div>

    <div style={{borderTop:'1px solid rgba(0,100,200,0.06)',padding:'3px 14px',background:'rgba(0,3,10,0.95)',display:'flex',gap:16,fontSize:8,color:'#1a2e3e',flexShrink:0}}>
      <span>SatScript v4.0</span><span>RK4 · J2 · Drag · Moon · Sun · Hohmann · CW Rendezvous · Link Budget</span>
      <span>{Object.keys(files).length} files</span>
      {result&&<span style={{color:'#003a22'}}>✓ {result.histories[0]?.length||0} pts/sat · {result.satNames.length} sats · {result.logs.length} log entries</span>}
    </div>
  </div>);
}
