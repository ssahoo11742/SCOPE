import { useRef, useEffect } from "react";
import { RE, GM } from '../constants.js';
import { SAT_COLORS } from '../constants.js';

const GS_COLORS = ['#ffcc44','#ff6644','#44ffcc','#ff44cc','#88ff44','#4488ff'];

export default function OrbitCanvas3D({
  histories, satNames, playhead,
  groundStations, losByFrame,
  maneuverPlans, satellites,
}) {
  const ref      = useRef(null);
  const stateRef = useRef({});
  const animRef  = useRef(null);
  const propsRef = useRef({});

  useEffect(() => {
    propsRef.current = { histories, satNames, playhead, groundStations, losByFrame, maneuverPlans, satellites };
    updateScene();
  }, [histories, satNames, playhead, groundStations, losByFrame, maneuverPlans, satellites]);

  const sc = 1/1000;

  function eciToThree(THREE, x, y, z) {
    return new THREE.Vector3(x*sc, z*sc, y*sc);
  }

  function latLonToXYZ(lat, lon, r) {
    const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
    return { x: r*Math.cos(phi)*Math.cos(lam), y: r*Math.sin(phi), z: r*Math.cos(phi)*Math.sin(lam) };
  }

  // Arrow: cone tip + cylinder shaft pointing in dir from origin
  function makeArrow(THREE, origin, dir, length, color, opacity) {
    const group   = new THREE.Group();
    const shaftL  = length * 0.72, headL = length * 0.28;
    const shaftR  = length * 0.018, headR = length * 0.055;
    const mat     = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacity ?? 0.92 });
    const shaft   = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftL, 8), mat);
    shaft.position.setY(shaftL / 2);
    const head    = new THREE.Mesh(new THREE.ConeGeometry(headR, headL, 10), mat);
    head.position.setY(shaftL + headL / 2);
    group.add(shaft); group.add(head);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), dir.clone().normalize());
    group.position.copy(origin);
    return group;
  }

  // Canvas-texture label sprite
  function makeLabelSprite(THREE, text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 48;
    const ctx = c.getContext('2d');
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = '#' + color.getHexString();
    ctx.fillText(text, 4, 32);
    const tex = new THREE.CanvasTexture(c);
    const sp  = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.92, depthWrite: false }));
    sp.scale.set(1.4, 0.28, 1);
    return sp;
  }

  // Sensor cone: nadir-pointing translucent cone + footprint circle on Earth
  function makeSensorCone(THREE, satPos, halfAngleDeg, color, altKm) {
    const objects = [];
    const halfRad  = halfAngleDeg * Math.PI / 180;
    const altScene = altKm * sc;
    const footR    = altScene * Math.tan(halfRad);

    // Translucent cone body
    const geo = new THREE.ConeGeometry(footR, altScene, 48, 1, true);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
    const cone = new THREE.Mesh(geo, mat);
    cone.position.setY(-altScene / 2); // apex at Y=0 (sat), base toward Earth

    // Spoke edges
    const edgeMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.30 });
    const spokes  = 8;
    for (let i = 0; i < spokes; i++) {
      const a   = (i / spokes) * Math.PI * 2;
      const pts = [new THREE.Vector3(0,0,0), new THREE.Vector3(footR*Math.cos(a), -altScene, footR*Math.sin(a))];
      const edge = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edgeMat);
      cone.add(edge);
    }

    // Group: align +Y to nadir-away (i.e. satellite radial direction from Earth)
    const group = new THREE.Group();
    group.add(cone);
    const satDir = satPos.clone().normalize();
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), satDir);
    group.position.copy(satPos);
    objects.push(group);

    // Footprint ring on Earth surface (world-space, computed from geometry)
    const earthR   = RE * sc;
    const satR     = satPos.length();
    const sinRho   = Math.min(1, Math.sin(halfRad) * satR / earthR);
    const earthHalf = Math.asin(sinRho);
    const fRadius  = earthR * Math.sin(earthHalf);
    const nadirPt  = satPos.clone().normalize().multiplyScalar(earthR);
    const up2      = Math.abs(satDir.y) < 0.9 ? new THREE.Vector3(0,1,0) : new THREE.Vector3(1,0,0);
    const t1       = new THREE.Vector3().crossVectors(satDir, up2).normalize();
    const t2       = new THREE.Vector3().crossVectors(satDir, t1).normalize();
    const fpPts    = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      fpPts.push(new THREE.Vector3(
        nadirPt.x + t1.x*fRadius*Math.cos(a) + t2.x*fRadius*Math.sin(a),
        nadirPt.y + t1.y*fRadius*Math.cos(a) + t2.y*fRadius*Math.sin(a),
        nadirPt.z + t1.z*fRadius*Math.cos(a) + t2.z*fRadius*Math.sin(a),
      ));
    }
    const fp = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(fpPts),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 })
    );
    objects.push(fp);
    return objects;
  }

  function updateScene() {
    const s = stateRef.current;
    if (!s.scene) return;
    const THREE = window.THREE;
    const { histories: h, satNames: names, playhead: ph,
            groundStations: gs, losByFrame: losData,
            maneuverPlans: plans, satellites: sats } = propsRef.current;

    // Clear all dynamic objects
    ['trails','satMeshes','gsMeshes','sensorMeshes','maneuverMeshes'].forEach(k => {
      s[k]?.forEach(m => s.scene.remove(m)); s[k] = [];
    });
    if (!h?.length) return;

    const frameIdx  = Math.min(Math.floor(ph * (h[0].length - 1)), h[0].length - 1);
    const currentLOS = losData?.[frameIdx] || [];

    // ── 1. Trails + satellite markers ──
    h.forEach((hist, si) => {
      if (!hist.length) return;
      const col    = new THREE.Color(SAT_COLORS[si % SAT_COLORS.length]);
      const endIdx = Math.floor(ph * hist.length);
      const simDurMin = (hist[hist.length-1]?.time||1)*365.25*24*60;
      const firstR    = Math.sqrt(hist[0].x**2+hist[0].y**2+hist[0].z**2)||6771;
      const ppo       = Math.max(50, Math.floor(hist.length / (simDurMin / (2*Math.PI*Math.sqrt(firstR**3/GM)/60))));
      const slice     = hist.slice(Math.max(0, endIdx-ppo), endIdx+1);

      // Trail
      const pts = slice.filter(d=>isFinite(d.x)).map(d=>eciToThree(THREE,d.x,d.y,d.z));
      if (pts.length > 1) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color:col}));
        s.scene.add(line); s.trails.push(line);
      }

      // Ghost ring
      if (endIdx < hist.length) {
        const d0=hist[endIdx]; if(!isFinite(d0?.x)) return;
        const r0=Math.sqrt(d0.x**2+d0.y**2+d0.z**2)*sc;
        const d1=hist[Math.max(0,endIdx-(ppo/4|0))];
        const ax=d0.x*sc,ay=d0.z*sc,az=d0.y*sc,bx=d1.x*sc,by=d1.z*sc,bz=d1.y*sc;
        const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,nl=Math.sqrt(nx*nx+ny*ny+nz*nz)||1;
        const nnx=nx/nl,nny=ny/nl,nnz=nz/nl;
        const len=Math.sqrt(ax*ax+ay*ay+az*az)||1,ux=ax/len,uy=ay/len,uz=az/len;
        const vx=nny*uz-nnz*uy,vy=nnz*ux-nnx*uz,vz=nnx*uy-nny*ux;
        const rPts=[];for(let a=0;a<=128;a++){const A=a/128*Math.PI*2;rPts.push(new THREE.Vector3(r0*(ux*Math.cos(A)+vx*Math.sin(A)),r0*(uy*Math.cos(A)+vy*Math.sin(A)),r0*(uz*Math.cos(A)+vz*Math.sin(A))));}
        const ring=new THREE.Line(new THREE.BufferGeometry().setFromPoints(rPts),new THREE.LineBasicMaterial({color:col,opacity:0.18,transparent:true}));
        s.scene.add(ring); s.trails.push(ring);
      }

      // Sat dot + glow
      if (endIdx < hist.length) {
        const d=hist[endIdx]; if(!isFinite(d.x)) return;
        const pos=eciToThree(THREE,d.x,d.y,d.z);
        const dot=new THREE.Mesh(new THREE.SphereGeometry(0.22,14,14),new THREE.MeshBasicMaterial({color:col}));
        dot.position.copy(pos); s.scene.add(dot); s.satMeshes.push(dot);
        [0.32,0.48,0.66].forEach((r,i)=>{
          const rp=[];for(let a=0;a<=64;a++){const A=a/64*Math.PI*2;rp.push(new THREE.Vector3(pos.x+r*Math.cos(A),pos.y,pos.z+r*Math.sin(A)));}
          const g=new THREE.Line(new THREE.BufferGeometry().setFromPoints(rp),new THREE.LineBasicMaterial({color:col,opacity:[0.85,0.45,0.18][i],transparent:true}));
          s.scene.add(g); s.satMeshes.push(g);
        });
        const cs=0.45,cmat=new THREE.LineBasicMaterial({color:col,opacity:0.7,transparent:true});
        [[[- cs,0,0],[cs,0,0]],[[0,-cs,0],[0,cs,0]],[[0,0,-cs],[0,0,cs]]].forEach(([a,b])=>{
          const cr=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(pos.x+a[0],pos.y+a[1],pos.z+a[2]),new THREE.Vector3(pos.x+b[0],pos.y+b[1],pos.z+b[2])]),cmat);
          s.scene.add(cr); s.satMeshes.push(cr);
        });
      }
    });

    // ── 2. Sensor cones ──
    h.forEach((hist, si) => {
      if (!hist.length) return;
      const satCfg = sats?.find(s2 => s2.name === names[si]);
      if (!satCfg?.sensorCone) return;
      const endIdx = Math.min(Math.floor(ph * hist.length), hist.length-1);
      const d = hist[endIdx]; if (!isFinite(d.x)) return;
      const pos     = eciToThree(THREE, d.x, d.y, d.z);
      const hexCol  = satCfg.sensorCone.color || SAT_COLORS[si % SAT_COLORS.length];
      const color   = new THREE.Color(hexCol);
      const alt     = d.alt || satCfg.altitude || 400;
      const meshes  = makeSensorCone(THREE, pos, satCfg.sensorCone.halfAngle, color, alt);
      meshes.forEach(m => { s.scene.add(m); s.sensorMeshes.push(m); });
    });

    // ── 3. Maneuver Δv arrows ──
    if (plans?.length) {
      plans.forEach(plan => {
        if (!plan?.sat) return;
        const si = names.indexOf(plan.sat);
        if (si < 0 || !h[si]?.length) return;
        const hist = h[si];
        const totalF = hist.length;

        plan.burns?.forEach((burn, bi) => {
          // Burn 1 at 25% through sim, Burn 2 after transfer time
          const frac = bi === 0 ? 0.25 : Math.min(0.92, 0.25 + (plan.transferTime || 0.5));
          const fi   = Math.min(Math.floor(totalF * frac), totalF - 1);
          const d    = hist[fi]; if (!d||!isFinite(d.x)) return;

          const pos    = eciToThree(THREE, d.x, d.y, d.z);
          const prev   = hist[Math.max(0, fi-1)];
          const dv     = new THREE.Vector3(d.x-prev.x, d.z-prev.z, d.y-prev.y).normalize();
          const dir    = dv.multiplyScalar(burn.dv >= 0 ? 1 : -1);

          const arrowLen = Math.max(0.45, Math.min(2.5, Math.abs(burn.dv) * 40));
          const col      = new THREE.Color(bi === 0 ? '#ffcc44' : '#ff8833');

          const arrow    = makeArrow(THREE, pos, dir, arrowLen, col);
          s.scene.add(arrow); s.maneuverMeshes.push(arrow);

          // Label
          const label  = makeLabelSprite(THREE, `\u0394v${bi+1} ${burn.dv.toFixed(3)} km/s`, col);
          label.position.copy(pos).add(dir.clone().normalize().multiplyScalar(arrowLen + 0.35));
          s.scene.add(label); s.maneuverMeshes.push(label);

          // Dashed ring at burn orbit
          const r0=Math.sqrt(d.x**2+d.y**2+d.z**2)*sc;
          const ax=d.x*sc,ay=d.z*sc,az=d.y*sc;
          const p2=hist[Math.max(0,fi-20)];
          const bx=p2.x*sc,by=p2.z*sc,bz=p2.y*sc;
          const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,nl=Math.sqrt(nx*nx+ny*ny+nz*nz)||1;
          const nnx=nx/nl,nny=ny/nl,nnz=nz/nl;
          const l2=Math.sqrt(ax*ax+ay*ay+az*az)||1,ux=ax/l2,uy=ay/l2,uz=az/l2;
          const vx=nny*uz-nnz*uy,vy=nnz*ux-nnx*uz,vz=nnx*uy-nny*ux;
          const rPts=[];for(let a=0;a<=64;a++){const A=a/64*Math.PI*2;rPts.push(new THREE.Vector3(r0*(ux*Math.cos(A)+vx*Math.sin(A)),r0*(uy*Math.cos(A)+vy*Math.sin(A)),r0*(uz*Math.cos(A)+vz*Math.sin(A))));}
          const ring=new THREE.Line(new THREE.BufferGeometry().setFromPoints(rPts),new THREE.LineBasicMaterial({color:col,opacity:0.28,transparent:true}));
          s.scene.add(ring); s.maneuverMeshes.push(ring);
        });
      });
    }

    // ── 4. Ground Stations ──
    if (gs?.length) {
      gs.forEach((station, gi) => {
        const color=new THREE.Color(GS_COLORS[gi%GS_COLORS.length]);
        const r=RE/1000;
        const pos=latLonToXYZ(station.lat,station.lon,r);
        const px=pos.x,py=pos.y,pz=pos.z;
        const hasLOS=currentLOS.some(l=>l.gsName===station.name&&l.inLOS);
        const normal=new THREE.Vector3(px,py,pz).normalize();
        const cH=0.18,cR=0.07;
        const cm=new THREE.Mesh(new THREE.ConeGeometry(cR,cH,8),new THREE.MeshBasicMaterial({color,opacity:hasLOS?1:0.6,transparent:true}));
        cm.position.set(px+normal.x*cH/2,py+normal.y*cH/2,pz+normal.z*cH/2);
        cm.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),normal);
        s.scene.add(cm); s.gsMeshes.push(cm);
        if (hasLOS){
          [0.12,0.22].forEach((rr,ri)=>{
            const rp=[];const up=Math.abs(normal.y)<0.9?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0);
            const t1=new THREE.Vector3().crossVectors(normal,up).normalize();
            const t2=new THREE.Vector3().crossVectors(normal,t1).normalize();
            for(let a=0;a<=48;a++){const A=a/48*Math.PI*2;rp.push(new THREE.Vector3(px+t1.x*rr*Math.cos(A)+t2.x*rr*Math.sin(A),py+t1.y*rr*Math.cos(A)+t2.y*rr*Math.sin(A),pz+t1.z*rr*Math.cos(A)+t2.z*rr*Math.sin(A)));}
            s.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rp),new THREE.LineBasicMaterial({color,opacity:[0.9,0.4][ri],transparent:true})));
            s.gsMeshes.push(s.gsMeshes[0]);
          });
        }
        currentLOS.filter(l=>l.gsName===station.name&&l.inLOS).forEach(l=>{
          const idx=names.indexOf(l.satName); if(idx<0)return;
          const hh=h[idx]; const ei=Math.min(Math.floor(ph*hh.length),hh.length-1);
          const dd=hh[ei]; if(!dd||!isFinite(dd.x))return;
          const sc2=new THREE.Color(SAT_COLORS[idx%SAT_COLORS.length]);
          const ll=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px,py,pz),eciToThree(THREE,dd.x,dd.y,dd.z)]),new THREE.LineBasicMaterial({color:sc2,opacity:0.6,transparent:true}));
          s.scene.add(ll); s.gsMeshes.push(ll);
        });
      });
    }
  }

  useEffect(() => {
    if (window.THREE) { initThree(); return; }
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
    script.onload = initThree;
    document.head.appendChild(script);
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, []);

  function initThree() {
    const THREE = window.THREE;
    if (!ref.current || stateRef.current.renderer) return;
    const W = ref.current.clientWidth || 320, H = 300;
    const renderer = new THREE.WebGLRenderer({ canvas: ref.current, antialias: true });
    renderer.setSize(W, H); renderer.setClearColor(0x040c18, 1);
    const scene  = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, W/H, 0.01, 500);
    camera.position.set(0, 8, 14);
    const earth = new THREE.Mesh(new THREE.SphereGeometry(RE/1000,32,32),new THREE.MeshPhongMaterial({color:0x1a4a8a,emissive:0x061218,shininess:15}));
    scene.add(earth);
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(RE/1000*1.025,32,32),new THREE.MeshBasicMaterial({color:0x2244ff,transparent:true,opacity:0.07,side:THREE.BackSide})));
    const eqPts=[];for(let a=0;a<=360;a+=2){const r=RE/1000*1.01;eqPts.push(new THREE.Vector3(r*Math.cos(a*Math.PI/180),0,r*Math.sin(a*Math.PI/180)));}
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(eqPts),new THREE.LineBasicMaterial({color:0x004488,opacity:0.4,transparent:true})));
    const sp=new Float32Array(3000);for(let i=0;i<3000;i++)sp[i]=(Math.random()-0.5)*300;
    const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(sp,3));
    scene.add(new THREE.Points(sg,new THREE.PointsMaterial({color:0xffffff,size:0.07})));
    scene.add(new THREE.AmbientLight(0x334466,0.7));
    const sun=new THREE.DirectionalLight(0xffffff,1.1);sun.position.set(20,10,10);scene.add(sun);
    let drag=false,lastM={x:0,y:0},sph={theta:0.5,phi:1.1,r:15};
    ref.current.addEventListener('mousedown',e=>{drag=true;lastM={x:e.clientX,y:e.clientY};});
    window.addEventListener('mouseup',()=>{drag=false;});
    window.addEventListener('mousemove',e=>{if(!drag)return;sph.theta-=(e.clientX-lastM.x)*0.012;sph.phi=Math.max(0.1,Math.min(Math.PI-0.1,sph.phi+(e.clientY-lastM.y)*0.012));lastM={x:e.clientX,y:e.clientY};});
    ref.current.addEventListener('wheel',e=>{sph.r=Math.max(8,Math.min(60,sph.r+e.deltaY*0.02));e.preventDefault();},{passive:false});
    stateRef.current = { renderer, scene, camera, earth, sph, trails:[], satMeshes:[], gsMeshes:[], sensorMeshes:[], maneuverMeshes:[] };
    updateScene();
    const animate=()=>{
      animRef.current=requestAnimationFrame(animate);
      const{theta,phi,r}=stateRef.current.sph;
      camera.position.set(r*Math.sin(phi)*Math.sin(theta),r*Math.cos(phi),r*Math.sin(phi)*Math.cos(theta));
      camera.lookAt(0,0,0); earth.rotation.y+=0.0008; renderer.render(scene,camera);
    };
    animate();
  }

  return (
    <div>
      <canvas ref={ref} style={{ width:'100%', height:300, borderRadius:10, border:'1px solid rgba(0,200,255,0.12)', display:'block', cursor:'grab' }}/>
      <div style={{ fontSize:8, color:'#335566', marginTop:4, display:'flex', gap:14, flexWrap:'wrap' }}>
        <span>drag to rotate · scroll to zoom</span>
        {satellites?.some(s => s.sensorCone) && <span style={{color:'rgba(0,200,150,0.5)'}}>▽ sensor cone + footprint</span>}
        {maneuverPlans?.length > 0 && <span style={{color:'rgba(255,180,50,0.5)'}}>▲ Δv burn arrows</span>}
      </div>
      <div style={{ display:'flex', gap:10, marginTop:5, flexWrap:'wrap' }}>
        {satNames?.map((n,i)=>{
          const cone=satellites?.find(s=>s.name===n)?.sensorCone;
          return (
            <div key={n} style={{display:'flex',alignItems:'center',gap:4,fontSize:9,fontFamily:'monospace',color:SAT_COLORS[i%SAT_COLORS.length]}}>
              <div style={{width:6,height:6,borderRadius:'50%',background:SAT_COLORS[i%SAT_COLORS.length]}}/>
              {n}{cone&&<span style={{opacity:0.55}}> {cone.halfAngle}°</span>}
            </div>
          );
        })}
        {groundStations?.map((gs,i)=>(
          <div key={gs.name} style={{display:'flex',alignItems:'center',gap:4,fontSize:9,fontFamily:'monospace',color:GS_COLORS[i%GS_COLORS.length]}}>
            <div style={{width:0,height:0,borderLeft:'4px solid transparent',borderRight:'4px solid transparent',borderBottom:`7px solid ${GS_COLORS[i%GS_COLORS.length]}`}}/>
            {gs.name}
          </div>
        ))}
      </div>
    </div>
  );
}