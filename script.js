(() => {
'use strict';
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const easeInOut=p=>p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;
const easeOut=p=>1-Math.pow(1-p,3);
const easeIn=p=>p*p*p;
const easeBack=p=>{const c1=1.70158,c3=c1+1;return 1+c3*Math.pow(p-1,3)+c1*Math.pow(p-1,2)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));

/* ---------- shared animated state ---------- */
const S={head:1,morph:0,dotA:0,orb:0,mint:0,wave:0,boop:0,listen:0,dragYaw:0,nod:0,face:'idle',busy:false};
const TW=[];
function tween(o,k,to,dur,ease=easeInOut){
  for(let i=TW.length-1;i>=0;i--) if(TW[i].o===o&&TW[i].k===k){TW[i].res();TW.splice(i,1)}
  return new Promise(res=>{ if(RM) dur=Math.min(dur,150); TW.push({o,k,from:o[k],to,t0:performance.now(),dur,ease,res}) });
}
function stepTweens(now){
  for(let i=TW.length-1;i>=0;i--){
    const a=TW[i], p=Math.min(1,(now-a.t0)/a.dur);
    a.o[a.k]=a.from+(a.to-a.from)*a.ease(p);
    if(p>=1){TW.splice(i,1);a.res()}
  }
}

/* ---------- DOM ---------- */
const body=document.body, input=$('#q'), form=$('#form'), bar=$('#bar');
const wordEl=$('#word'), statusEl=$('#status'), answerEl=$('#answer');
const scenes=[...document.querySelectorAll('.scene')];
function setStatus(w,done){
  wordEl.textContent=w; wordEl.style.animation='none'; void wordEl.offsetWidth; wordEl.style.animation='';
  statusEl.classList.toggle('done',!!done);
}

/* ---------- Three.js ---------- */
let GL=false, renderer,scene,camera,rig,bobG,headG,headMesh,base,fx,dots,dotMat,orbMesh,glowSpr,
    ctx,faceTex,antenna,bulb,handL,handR,chips=[],bead,ring,shadow,ray;
const FW=640,FH=440;
let narrow=false, halfW=4;

function squircle(geo,e,sx,sy,sz){
  const p=geo.attributes.position, nrm=geo.attributes.normal, f=v=>Math.sign(v)*Math.pow(Math.abs(v),e), g=v=>Math.sign(v)*Math.pow(Math.abs(v),2-e);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    p.setXYZ(i,f(x)*sx,f(y)*sy,f(z)*sz);
    const n=new THREE.Vector3(g(x)/sx,g(y)/sy,g(z)/sz).normalize();
    nrm.setXYZ(i,n.x,n.y,n.z);
  }
  p.needsUpdate=true; nrm.needsUpdate=true;
}
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}
function radialTex(inner,outer,size=256){
  const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');
  const gr=g.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);gr.addColorStop(0,inner);gr.addColorStop(1,outer);
  g.fillStyle=gr;g.fillRect(0,0,size,size);const t=new THREE.CanvasTexture(c);return t;
}

function initGL(){
  const canvas=$('#gl');
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  renderer.outputEncoding=THREE.sRGBEncoding;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.05;
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(35,1,.1,100); camera.position.set(0,0,8);

  /* environment so the glossy shell has something to reflect */
  const pm=new THREE.PMREMGenerator(renderer), es=new THREE.Scene();
  const gc=document.createElement('canvas');gc.width=4;gc.height=256;const gg=gc.getContext('2d');
  const grad=gg.createLinearGradient(0,0,0,256);grad.addColorStop(0,'#fff6ec');grad.addColorStop(.5,'#dcc6b8');grad.addColorStop(1,'#6e4a3a');
  gg.fillStyle=grad;gg.fillRect(0,0,4,256);
  es.add(new THREE.Mesh(new THREE.SphereGeometry(20,32,16),new THREE.MeshBasicMaterial({side:THREE.BackSide,map:new THREE.CanvasTexture(gc)})));
  const lightMat=new THREE.MeshBasicMaterial({color:new THREE.Color(7,7,7),side:THREE.DoubleSide});
  [[8,3,-6,6,6],[4,6,9,2,4],[10,4,0,11,0],[6,2,3,-3,9]].forEach(([w,h,x,y,z])=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),lightMat);m.position.set(x,y,z);m.lookAt(0,0,0);es.add(m)});
  scene.environment=pm.fromScene(es,.03).texture;
  const key=new THREE.DirectionalLight(0xfff0e0,1.1);key.position.set(-3,4,5);scene.add(key);
  const rim=new THREE.DirectionalLight(0xbfe9ff,.8);rim.position.set(4,2,-4);scene.add(rim);

  const shell=new THREE.MeshPhysicalMaterial({color:0xf3f0e8,roughness:.38,metalness:0,clearcoat:1,clearcoatRoughness:.22,envMapIntensity:1.0});
  const coral=new THREE.MeshPhysicalMaterial({color:0xff8a3d,roughness:.4,clearcoat:.8,clearcoatRoughness:.3,envMapIntensity:.9});

  rig=new THREE.Group();scene.add(rig);
  bobG=new THREE.Group();rig.add(bobG);
  headG=new THREE.Group();bobG.add(headG);

  const hg=new THREE.SphereGeometry(1,72,56);squircle(hg,.55,1.25,1.0,.95);
  headMesh=new THREE.Mesh(hg,shell);headG.add(headMesh);

  /* face visor: a patch of the same squircle, textured from a 2D canvas */
  const fc=document.createElement('canvas');fc.width=FW;fc.height=FH;ctx=fc.getContext('2d');
  faceTex=new THREE.CanvasTexture(fc);faceTex.encoding=THREE.sRGBEncoding;faceTex.anisotropy=4;
  const vg=new THREE.SphereGeometry(1,48,32,Math.PI/2-.82,1.64,Math.PI/2-.58,1.16);squircle(vg,.55,1.25*1.012,1.012,.95*1.012);
  const visor=new THREE.Mesh(vg,new THREE.MeshBasicMaterial({map:faceTex,transparent:true,toneMapped:false}));headG.add(visor);

  /* ears */
  [-1,1].forEach(s=>{
    const ear=new THREE.Mesh(new THREE.CylinderGeometry(.3,.3,.24,40),coral);ear.rotation.z=Math.PI/2;ear.position.set(s*1.36,0,0);headG.add(ear);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.17,.17,.27,32),shell);cap.rotation.z=Math.PI/2;cap.position.set(s*1.36,0,0);headG.add(cap);
  });
  /* antenna */
  antenna=new THREE.Group();antenna.position.set(0,.93,0);headG.add(antenna);
  const stalk=new THREE.Mesh(new THREE.CylinderGeometry(.035,.045,.5,16),shell);stalk.position.y=.25;antenna.add(stalk);
  bulb=new THREE.Mesh(new THREE.SphereGeometry(.13,24,16),new THREE.MeshStandardMaterial({color:0xff8a3d,emissive:0xff6a1a,emissiveIntensity:.8,roughness:.3}));bulb.position.y=.56;antenna.add(bulb);

  /* floating hands */
  const hGeo=new THREE.SphereGeometry(.27,32,24);squircle(hGeo,.7,1,1,1);
  handL=new THREE.Mesh(hGeo,shell);handR=new THREE.Mesh(hGeo,shell);bobG.add(handL,handR);
  [handL,handR].forEach(h=>{const cuff=new THREE.Mesh(new THREE.TorusGeometry(.2,.05,12,32),coral);cuff.position.y=-.2;cuff.rotation.x=Math.PI/2;h.add(cuff)});

  /* orbiting glass chips + gold bead */
  const chipMat=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.15,transparent:true,opacity:.88,clearcoat:1});
  for(let i=0;i<3;i++){const c=new THREE.Mesh(new THREE.BoxGeometry(.36,.36,.1),chipMat);bobG.add(c);chips.push(c)}
  bead=new THREE.Mesh(new THREE.SphereGeometry(.16,32,24),new THREE.MeshStandardMaterial({color:0xd9b24a,metalness:.85,roughness:.25,envMapIntensity:1.4}));bobG.add(bead);

  /* base: ring + soft shadow that stay put while Mishi floats */
  base=new THREE.Group();rig.add(base);
  ring=new THREE.Mesh(new THREE.TorusGeometry(1.45,.07,20,96),new THREE.MeshStandardMaterial({color:0xff8a3d,emissive:0xff6a1a,emissiveIntensity:.5,roughness:.4}));
  ring.rotation.x=Math.PI/2;ring.position.y=-1.72;base.add(ring);
  const r2=new THREE.Mesh(new THREE.TorusGeometry(1.12,.05,16,80),shell);r2.rotation.x=Math.PI/2;r2.position.y=-1.72;base.add(r2);
  shadow=new THREE.Mesh(new THREE.CircleGeometry(1.9,48),new THREE.MeshBasicMaterial({map:radialTex('rgba(30,10,0,.38)','rgba(30,10,0,0)'),transparent:true,depthWrite:false}));
  shadow.rotation.x=-Math.PI/2;shadow.position.y=-1.8;base.add(shadow);

  /* search sphere: dotted fibonacci globe that assembles from scattered points */
  fx=new THREE.Group();fx.visible=false;scene.add(fx);
  const N=720,pos=new Float32Array(N*3),sc=new Float32Array(N*3),seed=new Float32Array(N),R=1.5,ga=Math.PI*(3-Math.sqrt(5));
  for(let i=0;i<N;i++){
    const y=1-(i/(N-1))*2,r=Math.sqrt(1-y*y),th=ga*i;
    pos.set([Math.cos(th)*r*R,y*R,Math.sin(th)*r*R],i*3);
    const a=Math.random()*6.283,b=Math.acos(2*Math.random()-1),d=3+Math.random()*5;
    sc.set([Math.sin(b)*Math.cos(a)*d,Math.sin(b)*Math.sin(a)*d,Math.cos(b)*d-1],i*3);
    seed[i]=Math.random();
  }
  const dg=new THREE.BufferGeometry();
  dg.setAttribute('position',new THREE.BufferAttribute(pos,3));dg.setAttribute('aScatter',new THREE.BufferAttribute(sc,3));dg.setAttribute('aSeed',new THREE.BufferAttribute(seed,1));
  dotMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
    uniforms:{uMorph:{value:0},uTime:{value:0},uSize:{value:.075},uScale:{value:600},uMint:{value:0},uAlpha:{value:1},uMint2:{value:new THREE.Color(0x7dffd4)}},
    vertexShader:`attribute vec3 aScatter;attribute float aSeed;uniform float uMorph,uTime,uSize,uScale;varying float vA;
      void main(){vec3 p=mix(aScatter,position,uMorph);
        float w=sin(uTime*2.2+aSeed*6.2831)*.5+.5;p*=1.0+.05*w*uMorph;
        vec4 mv=modelViewMatrix*vec4(p,1.0);gl_Position=projectionMatrix*mv;
        float facing=normalize(normalMatrix*normalize(position)).z;
        float k=mix(.8,.3+.95*max(facing,0.),uMorph);
        gl_PointSize=uSize*uScale/-mv.z*k*(.85+.3*w);
        vA=mix(.9,.25+.75*smoothstep(-.25,.8,facing),uMorph);}`,
    fragmentShader:`uniform float uMint,uAlpha;uniform vec3 uMint2;varying float vA;
      void main(){vec2 c=gl_PointCoord-.5;float d=length(c);if(d>.5)discard;
        float a=smoothstep(.5,.38,d)*vA*uAlpha;gl_FragColor=vec4(mix(vec3(1.),uMint2,uMint),a);}`});
  dots=new THREE.Points(dg,dotMat);fx.add(dots);
  orbMesh=new THREE.Mesh(new THREE.SphereGeometry(1,48,32),new THREE.MeshBasicMaterial({color:0xeafff6,transparent:true,toneMapped:false}));fx.add(orbMesh);
  glowSpr=new THREE.Sprite(new THREE.SpriteMaterial({map:radialTex('rgba(125,255,212,.9)','rgba(125,255,212,0)'),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));fx.add(glowSpr);

  ray=new THREE.Raycaster();
  resize();
}

/* ---------- pose targets (scroll scenes) ---------- */
function poses(){
  const TAU=6.283;
  return narrow?[
    {fx:0,y:1.2,s:.5,ry:-.35,rx:.06,rz:0},
    {fx:0,y:1.22,s:.56,ry:.5,rx:.12,rz:.05},
    {fx:0,y:1.25,s:.5,ry:.55+TAU,rx:.05,rz:-.06},
    {fx:0,y:1.0,s:.7,ry:TAU,rx:.08,rz:0}
  ]:[
    {fx:.5,y:.0,s:.8,ry:-.45,rx:.06,rz:0},
    {fx:.5,y:.1,s:.98,ry:.5,rx:.14,rz:.06},
    {fx:-.56,y:.0,s:.82,ry:.55+TAU,rx:.05,rz:-.08},
    {fx:.3,y:.62,s:.92,ry:TAU,rx:.08,rz:0}
  ];
}
let cur=null;
function targetPose(){
  const P=poses(),vh=innerHeight;let i=0,f=0;
  for(let k=0;k<scenes.length;k++){const r=scenes[k].getBoundingClientRect();if(r.top<=vh*.55){i=k;f=clamp((vh*.55-r.top)/r.height,0,1)}}
  const a=P[i],b=P[Math.min(i+1,P.length-1)],w=sstep(.55,1,f),o={};
  for(const k in a)o[k]=lerp(a[k],b[k],w);
  return o;
}

/* ---------- face drawing ---------- */
let blink=0,blinkT=-1,nextBlink=2.5,look={x:0,y:0};
function drawFace(t){
  const c=ctx;c.clearRect(0,0,FW,FH);
  const g=c.createLinearGradient(0,0,FW,FH);g.addColorStop(0,'#0b2c2d');g.addColorStop(1,'#041314');
  rr(c,6,6,FW-12,FH-12,130);c.fillStyle=g;c.fill();
  c.save();rr(c,6,6,FW-12,FH-12,130);c.clip();
  const sh=c.createLinearGradient(0,0,FW*.7,FH);sh.addColorStop(0,'rgba(255,255,255,.16)');sh.addColorStop(.35,'rgba(255,255,255,.03)');sh.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle=sh;c.fillRect(0,0,FW,FH);c.restore();
  const cx=FW/2,cy=FH/2-4,gap=122,face=S.face,bl=1-blink*.92;
  c.shadowColor='#7dffd4';c.shadowBlur=30;c.fillStyle='#8dffdc';c.strokeStyle='#8dffdc';c.lineCap='round';
  for(const s of[-1,1]){
    const x=cx+s*gap+look.x*30,y=cy+look.y*18;
    if(face==='happy'){
      c.lineWidth=15;c.beginPath();c.arc(x,y+16,36,Math.PI*1.1,Math.PI*1.9);c.stroke();
    }else if(face==='search'){
      c.lineWidth=7;c.beginPath();c.arc(x,y,40,0,6.283);c.stroke();
      c.beginPath();c.arc(x,y,18,t*5+s,t*5+s+4.4);c.stroke();
    }else{
      const ry=(46+S.listen*14)*bl,rx=31+S.listen*4;
      c.beginPath();c.ellipse(x,y,rx,Math.max(ry,4),0,0,6.283);c.fill();
      c.shadowBlur=0;c.fillStyle='rgba(255,255,255,.85)';c.beginPath();c.ellipse(x-9,y-ry*.38,7,Math.max(ry*.2,2),0,0,6.283);c.fill();
      c.shadowBlur=30;c.fillStyle='#8dffdc';
    }
  }
  c.shadowBlur=0;
  c.fillStyle='rgba(255,138,61,.34)';
  for(const s of[-1,1]){c.beginPath();c.ellipse(cx+s*(gap+44),cy+78,30,16,0,0,6.283);c.fill()}
  c.strokeStyle='#8dffdc';c.lineWidth=8;c.shadowColor='#7dffd4';c.shadowBlur=14;c.beginPath();
  if(face==='happy'){c.arc(cx,cy+58,34,.15*Math.PI,.85*Math.PI)}
  else if(S.listen>.5){c.ellipse(cx,cy+84,13,11,0,0,6.283)}
  else{c.arc(cx,cy+62,24,.2*Math.PI,.8*Math.PI)}
  c.stroke();c.shadowBlur=0;
  faceTex.needsUpdate=true;
}

/* ---------- pointer ---------- */
const ptr={x:0,y:0,t:-99,dx:0,dy:0};
const ndc=(cx,cy)=>({x:cx/innerWidth*2-1,y:-(cy/innerHeight*2-1)});
let dragging=false,lastX=0;
function hitHead(e){
  if(!GL||S.head<.5)return false;const n=ndc(e.clientX,e.clientY);ray.setFromCamera(new THREE.Vector2(n.x,n.y),camera);return ray.intersectObject(headMesh).length>0;
}
addEventListener('pointermove',e=>{
  const n=ndc(e.clientX,e.clientY);ptr.x=n.x;ptr.y=n.y;ptr.t=performance.now();
  if(dragging){S.dragYaw+=(e.clientX-lastX)*.014;lastX=e.clientX}
},{passive:true});
addEventListener('pointerdown',e=>{
  if(S.busy)return;
  if(hitHead(e)){boop(); if(e.pointerType==='mouse'){dragging=true;lastX=e.clientX}}
});
addEventListener('pointerup',()=>{dragging=false});
function boop(){
  if(S.face==='search')return;
  S.face='happy';S.boop=1;tween(S,'boop',0,900,easeOut);
  S.wave=1;setTimeout(()=>tween(S,'wave',0,500),1400);
  setTimeout(()=>{if(!S.busy)S.face='idle'},1800);
}

/* ---------- layout ---------- */
function resize(){
  const w=innerWidth,h=innerHeight;
  if(!GL)return;
  renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
  narrow=w/h<.9||w<860;halfW=Math.tan(17.5*Math.PI/180)*8*camera.aspect;
  const dotScale=narrow?clamp(halfW/2.3,.35,1):1;fx.scale.setScalar(dotScale);
  dotMat.uniforms.uScale.value=renderer.domElement.height/(2*Math.tan(17.5*Math.PI/180));
  document.documentElement.style.setProperty('--orb-r',(1.5*dotScale*h/5.04)+'px');
  if(!cur)cur=Object.assign({},poses()[0]);
}
addEventListener('resize',resize);

/* ---------- main loop ---------- */
let last=performance.now(),T=0;
function frame(now){
  requestAnimationFrame(frame);
  const dt=clamp((now-last)/1000,0,.05);last=now;T+=dt;
  stepTweens(now);
  if(!GL)return;
  const k=1-Math.exp(-dt*(RM?12:4.2)),tp=targetPose();
  for(const key in tp)cur[key]+=(tp[key]-cur[key])*k;
  rig.position.set(cur.fx*halfW*(narrow?0:1),cur.y,0);
  rig.scale.setScalar(cur.s);
  S.dragYaw+=((dragging?S.dragYaw:Math.round(S.dragYaw/6.283)*6.283)-S.dragYaw)*(dragging?0:1-Math.exp(-dt*2.5));
  rig.rotation.set(cur.rx,cur.ry+S.dragYaw,cur.rz);

  /* where is Mishi looking? the cursor, or the search bar while you type */
  const pv=rig.position.clone().project(camera);
  let tx=ptr.x,ty=ptr.y;
  if(S.listen>.5){const r=bar.getBoundingClientRect(),n=ndc(r.left+r.width*.5,r.top+r.height*.5);tx=n.x;ty=n.y}
  else if(now-ptr.t>4500){tx=Math.sin(T*.5)*.7;ty=Math.sin(T*.37)*.3}
  const fin=v=>Number.isFinite(v)?v:0,dx=fin(tx-pv.x),dy=fin(ty-pv.y);
  const yaw=clamp(dx*.5,-.6,.6),pitch=clamp(-dy*.4,-.4,.4);
  headG.rotation.y+=(yaw-headG.rotation.y)*(1-Math.exp(-dt*6));
  headG.rotation.x+=(pitch+S.nod*.25-headG.rotation.x)*(1-Math.exp(-dt*7));
  headG.rotation.z=Math.sin(T*1.1)*.03+clamp(dx*-.05,-.08,.08);
  look.x+=(clamp(dx*1.1,-1,1)-look.x)*(1-Math.exp(-dt*9));look.y+=(clamp(dy*1.2,-1,1)-look.y)*(1-Math.exp(-dt*9));
  S.nod*=Math.exp(-dt*8);

  /* blink */
  nextBlink-=dt;if(nextBlink<=0&&blinkT<0){blinkT=0;nextBlink=2.2+Math.random()*3}
  blink=0;
  if(blinkT>=0){blinkT+=dt/.16;blink=blinkT<1?blinkT:2-blinkT;if(blinkT>=2){blinkT=-1;blink=0}}
  drawFace(T);

  /* float, squash, spin-out while searching */
  const amp=RM?.3:1,bob=Math.sin(T*1.6)*.09*amp+S.boop*.35*Math.abs(Math.sin(S.boop*9));
  bobG.position.y=bob;
  const hs=Math.max(S.head,.0001),sq=1+S.boop*.05*Math.sin(S.boop*14);
  bobG.scale.set(hs/sq,hs*sq,hs/sq);
  bobG.rotation.y=(1-S.head)*6.283;
  base.scale.setScalar(Math.max(S.head,.0001));
  shadow.scale.setScalar(1-bob*.5);
  ring.material.emissiveIntensity=.45+.25*Math.sin(T*2);

  antenna.rotation.z=Math.sin(T*2.1)*.1-headG.rotation.y*.2;antenna.rotation.x=Math.cos(T*1.7)*.06;
  bulb.material.emissiveIntensity=.7+.5*Math.sin(T*3)+S.listen*.8;

  const w=S.wave;
  handL.position.set(-1.78,-.95+Math.sin(T*1.8+1)*.07*amp,.35);
  handR.position.set(1.78+w*.05,-.95+Math.sin(T*1.8)*.07*amp+w*1.45+Math.sin(T*13)*.1*w,.35);
  handR.rotation.z=Math.sin(T*13)*.45*w;handL.rotation.z=0;
  chips.forEach((c,i)=>{const a=T*.45+i*2.1;c.position.set(Math.cos(a)*2.25,.7+Math.sin(T*1.1+i)*.35-i*.45,Math.sin(a)*1.2-.2);c.rotation.set(T*.5+i,T*.7,i)});
  const ba=T*.35+1;bead.position.set(Math.cos(ba)*-2.0,-.55+Math.sin(T*1.3)*.2,Math.sin(ba)*1.1+.3);

  /* search sphere + orb */
  fx.visible=S.dotA>.01||S.orb>.01;
  if(fx.visible){
    dotMat.uniforms.uMorph.value=S.morph;dotMat.uniforms.uTime.value=T;dotMat.uniforms.uMint.value=S.mint;dotMat.uniforms.uAlpha.value=S.dotA;
    dots.rotation.y+=dt*(.5+(1-S.morph)*1.2);dots.rotation.x=Math.sin(T*.6)*.18;
    const os=1.5*S.orb*(1+.03*Math.sin(T*4));orbMesh.scale.setScalar(Math.max(os,.0001));orbMesh.material.opacity=clamp(S.orb*1.4,0,1);
    glowSpr.scale.setScalar(Math.max(os*3.6,.0001));glowSpr.material.opacity=clamp(S.orb,0,1)*.9;
  }
  renderer.render(scene,camera);
}

/* ---------- answers ---------- */
function localAnswer(q){
  const s=q.trim(),l=s.toLowerCase();
  if(/^(hi|hello|hey|hola|namaste|yo)\b/.test(l))return "Hello! I'm Mishi. Ask me a question, a sum or a plan and I'll do my best.";
  if(/\btime\b/.test(l))return "It is "+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+" where you are.";
  if(/\b(date|day|today)\b/.test(l))return "Today is "+new Date().toLocaleDateString([],{weekday:'long',year:'numeric',month:'long',day:'numeric'})+".";
  if(/^[\d\s+\-*/().%]+$/.test(s)&&/\d/.test(s)){try{const v=Function('"use strict";return ('+s+')')();if(Number.isFinite(v))return s+" = "+(+v.toFixed(6))}catch(e){}}
  if(/joke/.test(l))return "Why did the robot go on holiday? It needed to recharge its batteries.";
  if(/who are you|your name|what are you/.test(l))return "I'm Mishi, a small, curious AI assistant. I think, search, analyze and compose answers for you.";
  return "I could not reach my full brain from this view, so this is a demo answer. Try a greeting, the time, or a sum like 48*12.";
}
const withTimeout=(p,ms)=>Promise.race([p,new Promise(r=>setTimeout(()=>r(null),ms))]);

/* >>> To connect your own AI, replace the body of getAnswer() with a call to your API
   and return {text:'...', src:'Answered by ...'} <<< */
async function getAnswer(q){
  try{
    const sample=window.claude&&window.claude.use?await window.claude.use('sample'):null;
    if(sample){
      const prompt="You are Mishi, a warm, curious AI assistant with a small robot body. Answer the question below in plain text, under 110 words, friendly and direct. No markdown, no headings, no bullet symbols; use short paragraphs or simple numbered lines if a plan is requested. Today is "+new Date().toDateString()+".\n\nQuestion: "+q;
      const r=await withTimeout(sample(prompt,{modelTier:'quick',cache:false}),40000);
      const text=r&&r.text&&r.text.trim();
      if(text)return{text,src:'Answered by Claude'};
    }
  }catch(e){}
  return{text:localAnswer(q),src:'Demo answer'};
}

/* ---------- the search sequence ---------- */
async function runSearch(q){
  if(S.busy)return;S.busy=true;
  const answerP=getAnswer(q);
  closeAnswer();
  input.blur();S.listen=0;
  body.classList.add('searching');
  S.face='search';setStatus('Thinking');
  S.morph=0;S.mint=0;S.orb=0;
  tween(S,'head',0,RM?100:700,easeIn);
  tween(S,'dotA',1,500,easeOut);
  tween(S,'morph',1,RM?100:1500,easeOut);
  for(const s of['Thinking','Searching','Analyzing','Composing']){setStatus(s);await wait(RM?450:1050)}
  const ans=await answerP;
  setStatus('Done',true);tween(S,'mint',1,450);
  await wait(650);
  tween(S,'dotA',0,500);await tween(S,'orb',1,700,easeOut);
  showAnswer(q,ans);
  body.classList.remove('searching');body.classList.add('answering');
  S.face='happy';S.wave=1;setTimeout(()=>tween(S,'wave',0,500),1800);
  tween(S,'head',1,RM?100:1000,easeBack);
  await tween(S,'orb',0,650,easeIn);
  S.morph=0;S.mint=0;
  await wait(1800);
  S.face='idle';S.busy=false;
}
function showAnswer(q,a){
  $('#aq').textContent='You asked · '+q;
  const ab=$('#ab');ab.textContent=a.text;
  if(a.src==='Demo answer'){ab.append('\n\n');const l=document.createElement('a');l.className='a-link';l.target='_blank';l.rel='noopener noreferrer';l.href='https://www.google.com/search?q='+encodeURIComponent(q);l.textContent='Search the web for this question';ab.append(l)}
  $('#asrc').textContent=a.src;
  answerEl.hidden=false;requestAnimationFrame(()=>requestAnimationFrame(()=>answerEl.classList.add('show')));
}
function closeAnswer(){
  answerEl.classList.remove('show');body.classList.remove('answering');
  setTimeout(()=>{if(!answerEl.classList.contains('show'))answerEl.hidden=true},450);
}
$('#ax').addEventListener('click',()=>{closeAnswer()});
$('#stage').addEventListener('click',()=>{if(body.classList.contains('answering')&&!S.busy)closeAnswer()});
$('#aagain').addEventListener('click',()=>{closeAnswer();focusAsk(false)});
$('#acopy').addEventListener('click',async()=>{
  const t=$('#ab').textContent.split('\n\nSearch the web')[0];
  try{await navigator.clipboard.writeText(t);$('#acopy').textContent='Copied'}catch(e){const r=document.createRange();r.selectNodeContents($('#ab'));const s=getSelection();s.removeAllRanges();s.addRange(r);$('#acopy').textContent='Selected'}
  setTimeout(()=>$('#acopy').textContent='Copy',1400);
});
addEventListener('keydown',e=>{if(e.key==='Escape'&&!answerEl.hidden&&!S.busy)closeAnswer()});

/* ---------- search bar wiring ---------- */
form.addEventListener('submit',e=>{
  e.preventDefault();const q=input.value.trim();
  if(!q){bar.classList.remove('shake');void bar.offsetWidth;bar.classList.add('shake');input.focus();return}
  input.value='';runSearch(q);
});
input.addEventListener('focus',()=>{if(!S.busy){S.listen=1;S.face='idle'}});
input.addEventListener('blur',()=>{S.listen=0});
input.addEventListener('input',()=>{S.nod=1;if(blinkT<0)blinkT=0});
document.querySelectorAll('.chip').forEach(c=>c.addEventListener('click',()=>{input.value=c.textContent;form.requestSubmit()}));
function focusAsk(scroll=true){
  if(scroll)scrollTo({top:0,behavior:RM?'auto':'smooth'});
  setTimeout(()=>input.focus({preventScroll:true}),scroll?550:50);
}
document.querySelectorAll('[data-ask]').forEach(b=>b.addEventListener('click',()=>focusAsk(true)));
document.querySelectorAll('a[href^="#"]').forEach(a=>a.addEventListener('click',e=>{
  const id=a.getAttribute('href').slice(1),el=id==='top'?document.body:document.getElementById(id);if(!el)return;e.preventDefault();
  scrollTo({top:id==='top'?0:el.getBoundingClientRect().top+scrollY-20,behavior:RM?'auto':'smooth'});
}));

/* typewriter placeholder */
(()=>{
  const lines=['Ask Mishi anything','What should I cook tonight?','Explain quantum computing simply','Plan my weekend in Goa','Write a polite reply to my landlord'];
  let li=0,ci=0,del=false;
  (function tick(){
    if(document.activeElement===input||RM){setTimeout(tick,1200);return}
    const s=lines[li];ci+=del?-1:1;input.placeholder=s.slice(0,ci)||'\u00a0';
    let d=del?25:55;
    if(!del&&ci===s.length){del=true;d=1600}else if(del&&ci===0){del=false;li=(li+1)%lines.length;d=350}
    setTimeout(tick,d);
  })();
})();

/* ---------- boot ---------- */
try{initGL();GL=true;resize()}catch(err){GL=false;console.warn('WebGL unavailable',err)}
requestAnimationFrame(frame);
})();