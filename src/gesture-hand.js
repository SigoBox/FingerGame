import * as THREE from 'three';

// Original fitted wizard glove. No model, texture or emblem is extracted from another game.
const V = () => new THREE.Vector3(), TAU = Math.PI * 2;
const FINGERS = [[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]];
const clamp = THREE.MathUtils.clamp;

function leatherGrain() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(128, 128);
  let seed = 71;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 112 + (seed >>> 27) * 2;
    image.data.set([value,value,value,255],i*4);
  }
  ctx.putImageData(image,0,0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(2,3);
  return texture;
}

// All surfaces share one dynamic mesh: a handful of material passes, not forty separate joints.
function surfaceBuilder(materials) {
  const points=[],uvs=[],indices=[],groups=[]; let current=0,start=0;
  return {
    material(index) {
      if(indices.length>start) groups.push([start,indices.length-start,current]);
      start=indices.length;current=index;
    },
    surface(rows,columns,sample,colour=()=>1,reverse=false) {
      const begin=points.length;
      for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
        points.push({sample,u:j/rows,v:i/columns,shade:colour(j/rows,i/columns)});uvs.push(i/columns,j/rows);
      }
      for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
        const a=begin+j*(columns+1)+i,b=a+columns+1;
        if(reverse)indices.push(a,a+1,b,a+1,b+1,b);else indices.push(a,b,a+1,a+1,b,b+1);
      }
    },
    build() {
      if(indices.length>start)groups.push([start,indices.length-start,current]);
      const geometry=new THREE.BufferGeometry(),colours=new Float32Array(points.length*3);
      const position=new THREE.BufferAttribute(new Float32Array(points.length*3),3).setUsage(THREE.DynamicDrawUsage);
      points.forEach(({shade},i)=>colours.set([shade,shade,shade],i*3));
      geometry.setAttribute('position',position);geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
      geometry.setAttribute('color',new THREE.BufferAttribute(colours,3));geometry.setIndex(indices);
      groups.forEach(([a,b,m])=>geometry.addGroup(a,b,m));
      const mesh=new THREE.Mesh(geometry,materials);mesh.frustumCulled=false;mesh.name='Tailored wizard glove';
      const out=V();
      return {mesh,triangles:indices.length/3,update(pose){
        points.forEach(({sample,u,v},i)=>{sample(out,u,v,pose);out.toArray(position.array,i*3);});
        position.needsUpdate=true;geometry.computeVertexNormals();
      }};
    },
  };
}

export function createGestureHand() {
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(50,1,.01,10);
  const rig=new THREE.Group();scene.add(rig);rig.visible=false;
  scene.add(new THREE.HemisphereLight('#e7efff','#392a32',2.5));
  const key=new THREE.DirectionalLight('#ffe3ba',3.2);key.position.set(-1.4,2,3);scene.add(key);
  const rim=new THREE.DirectionalLight('#a5bedc',1.2);rim.position.set(2,.4,-1);scene.add(rim);
  const grain=leatherGrain();
  const material=(color,roughness,extra={})=>new THREE.MeshStandardMaterial({color,roughness,vertexColors:true,...extra});
  const materials=[
    material('#614333',.74,{bumpMap:grain,bumpScale:.00045}),
    material('#75513b',.81,{bumpMap:grain,bumpScale:.00035}),
    material('#bda887',.92),material('#233947',.96,{bumpMap:grain,bumpScale:.0007}),
    material('#ded0ac',.94),material('#977a43',.4,{metalness:.73}),
  ];
  const raw=Array.from({length:21},V),joints=Array.from({length:21},V);
  const pose={joints,right:V(),up:V(),front:V(),wrist:V(),width:.09,length:.09,fingers:[],sleeve:[],outline:[],centre:V()};
  const palmPoints=Array.from({length:10},V),palmCurve=new THREE.CatmullRomCurve3(palmPoints,true,'centripetal');
  pose.outline=Array.from({length:33},V);
  const makeRing=()=>({centre:V(),side:V(),normal:V(),radius:0,depth:0});
  const fingerRings=FINGERS.map(()=>Array.from({length:19},makeRing));
  const curves=FINGERS.map(ids=>new THREE.CatmullRomCurve3(ids.map(i=>joints[i]),false,'centripetal'));
  const sleeveRings=Array.from({length:17},makeRing);pose.fingers=fingerRings;pose.sleeve=sleeveRings;
  const tangent=V(),side=V(),normal=V(),elbow=V();
  const sleeveCurve=new THREE.CubicBezierCurve3(V(),V(),V(),V());
  const build=surfaceBuilder(materials);
  const ringAt=(rings,u)=>rings[Math.round(u*(rings.length-1))];
  function onRing(out,ring,angle,radial=1) {
    return out.copy(ring.centre).addScaledVector(ring.side,Math.cos(angle)*ring.radius*radial)
      .addScaledVector(ring.normal,Math.sin(angle)*ring.depth*radial);
  }
  // A hand-shaped closed perimeter, filled knuckle webbing, curved back and a padded palm.
  build.material(0);
  for(const direction of [1,-1])build.surface(8,32,(out,u,v,p)=>{
    const edge=p.outline[Math.round(v*32)],dome=Math.sqrt(Math.max(0,1-u*u));
    return out.copy(p.centre).lerp(edge,u).addScaledVector(p.front,direction*p.width*(.065+.10*dome));
  },(u,v)=>.91+.05*Math.sin(v*TAU)+.025*Math.cos(u*6),direction===1);
  build.surface(3,32,(out,u,v,p)=>out.copy(p.outline[Math.round(v*32)]).addScaledVector(p.front,(u*2-1)*p.width*.065));
  // Smooth, tapering fingers with small joint swells and rounded tips.
  FINGERS.forEach((_,f)=>build.surface(18,12,(out,u,v,p)=>onRing(out,ringAt(p.fingers[f],u),v*TAU),
    (u,v)=>.9+.08*Math.sin(v*TAU)-.035*Math.cos(u*Math.PI*6)));
  build.surface(4,20,(out,u,v,p)=>{
    const a=v*TAU;return out.copy(p.wrist).addScaledVector(p.up,(-.3+u*.3)*p.length)
      .addScaledVector(p.right,Math.cos(a)*p.width*.30).addScaledVector(p.front,Math.sin(a)*p.width*.19);
  });
  // Fitted thumb-base patch, rather than a separate round ball at the thumb joint.
  build.material(1);
  build.surface(6,16,(out,u,v,p)=>{
    const a=v*TAU,r=u;
    return out.copy(p.wrist).addScaledVector(p.up,p.length*(.36+.22*r*Math.sin(a)))
      .addScaledVector(p.right,p.width*(.26+.14*r*Math.cos(a)))
      .addScaledVector(p.front,p.width*(.12+.045*(1-r*r)));
  },()=>.95);
  for(const x of [-.22,0,.22])build.surface(12,4,(out,u,v,p)=>{
    const t=.22+u*.61,a=v*TAU,cross=x*p.width*(1+.2*Math.sin(u*Math.PI));
    return out.copy(p.wrist).addScaledVector(p.up,t*p.length).addScaledVector(p.right,cross+Math.cos(a)*p.width*.018)
      .addScaledVector(p.front,p.width*.153+Math.sin(a)*p.width*.008);
  });
  // Waxed stitches along the wrist and back-of-hand panels.
  build.material(2);
  for(let i=0;i<28;i++)build.surface(1,3,(out,u,v,p)=>{
    const a=(i+.15+u*.5)/28*TAU;
    return out.copy(p.wrist).addScaledVector(p.up,-.19*p.length+(v-.5)*p.width*.008)
      .addScaledVector(p.right,Math.cos(a)*p.width*.304).addScaledVector(p.front,Math.sin(a)*p.width*.193);
  });
  for(const x of [-.22,0,.22])for(let i=0;i<10;i++)build.surface(1,2,(out,u,v,p)=>{
    const t=.26+(i+u*.45)*.052;
    return out.copy(p.wrist).addScaledVector(p.up,t*p.length).addScaledVector(p.right,x*p.width+(v-.5)*p.width*.011)
      .addScaledVector(p.front,p.width*.163);
  });
  build.material(3);
  build.surface(16,24,(out,u,v,p)=>onRing(out,ringAt(p.sleeve,u),v*TAU,
    1+.045*Math.sin(v*TAU*7+u*5)*Math.sin(u*Math.PI)+.018*Math.sin(u*39)),
    (u,v)=>.84+.13*Math.cos(v*TAU*7+u*5)+.03*Math.sin(u*29));
  // An ivory shirt edge under a restrained turned-back leather cuff.
  build.material(4);
  build.surface(3,24,(out,u,v,p)=>{
    const a=v*TAU;return out.copy(p.wrist).addScaledVector(p.up,(-.40+u*.16)*p.length)
      .addScaledVector(p.right,Math.cos(a)*p.width*.35).addScaledVector(p.front,Math.sin(a)*p.width*.22);
  },(u,v)=>.91+.09*Math.cos(v*TAU*13));
  build.material(1);
  build.surface(4,24,(out,u,v,p)=>{
    const a=v*TAU;return out.copy(p.wrist).addScaledVector(p.up,(-.74+u*.34)*p.length)
      .addScaledVector(p.right,Math.cos(a)*p.width*.39).addScaledVector(p.front,Math.sin(a)*p.width*.26);
  });
  build.material(5);
  for(const t of [-.72,-.43])build.surface(1,24,(out,u,v,p)=>{
    const a=v*TAU;return out.copy(p.wrist).addScaledVector(p.up,(t+u*.014)*p.length)
      .addScaledVector(p.right,Math.cos(a)*p.width*.396).addScaledVector(p.front,Math.sin(a)*p.width*.266);
  });
  for(const x of [-.24,.24,0])build.surface(5,12,(out,u,v,p)=>{
    const radius=p.width*(x===0?.047:.033),t=u*Math.PI,a=v*TAU;
    return out.copy(p.wrist).addScaledVector(p.up,-.565*p.length+Math.sin(t)*Math.sin(a)*radius)
      .addScaledVector(p.right,x*p.width+Math.sin(t)*Math.cos(a)*radius)
      .addScaledVector(p.front,p.width*.263+Math.cos(t)*radius*.42);
  });
  const model=build.build();rig.add(model.mesh);
  let lastState=null,updates=0;
  function updatePose(state){
    const h=Math.tan(THREE.MathUtils.degToRad(25)),w=h*camera.aspect;
    state.points.forEach((p,i)=>{
      const z=-.85-clamp((p.z??0)-(state.points[0].z??0),-.3,.3)*.5;
      raw[i].set((1-p.x*2)*w*-z,(1-p.y*2)*h*-z,z);
    });
    // Keep the pointing finger on its real target while constraining oversized webcam projections.
    const observedWidth=raw[5].distanceTo(raw[17]),observedLength=raw[0].distanceTo(raw[9]);
    const factor=clamp(.095/Math.max(.04,observedWidth),.65,1.45),anchor=raw[8];
    raw.forEach((p,i)=>joints[i].copy(p).sub(anchor).multiplyScalar(factor).add(anchor));
    pose.wrist.copy(joints[0]);pose.up.subVectors(joints[9],joints[0]).normalize();
    pose.right.subVectors(joints[5],joints[17]);pose.right.addScaledVector(pose.up,-pose.right.dot(pose.up)).normalize();
    pose.front.crossVectors(pose.right,pose.up).normalize();if(pose.front.z<0)pose.front.negate();
    pose.width=clamp(observedWidth*factor,.06,.145);pose.length=clamp(observedLength*factor,.055,.14);
    const outline=(i,base,x,y)=>palmPoints[i].copy(base).addScaledVector(pose.right,x*pose.width).addScaledVector(pose.up,y*pose.length);
    outline(0,joints[0],.3,-.05);outline(1,joints[0],-.28,-.05);outline(2,joints[0],-.42,.3);
    outline(3,joints[17],-.085,-.04);outline(4,joints[17],0,.06);outline(5,joints[13],0,.11);
    outline(6,joints[9],0,.12);outline(7,joints[5],.055,.08);outline(8,joints[5],.14,-.2);outline(9,joints[0],.44,.3);
    pose.centre.copy(pose.wrist).addScaledVector(pose.up,pose.length*.51);
    pose.outline.forEach((p,i)=>palmCurve.getPoint(i/32,p));
    const radii=[.123,.112,.116,.108,.09];
    FINGERS.forEach((ids,f)=>{
      const curve=curves[f];
      fingerRings[f].forEach((ring,i)=>{
        const u=i/18;curve.getPoint(u,ring.centre);curve.getTangent(u,tangent).normalize();
        side.crossVectors(tangent,pose.front).normalize();normal.crossVectors(side,tangent).normalize();
        ring.side.copy(side);ring.normal.copy(normal);
        const taper=1-.35*u,rounded=u>.88?Math.sqrt(Math.max(.015,1-((u-.88)/.125)**2)):1;
        ring.radius=pose.width*radii[f]*taper*rounded*(1+.055*Math.cos(u*TAU*3));ring.depth=ring.radius*.88;
        if(i===0)ring.centre.addScaledVector(tangent,-pose.width*.08);
      });
    });
    const cuffStart=normal.copy(pose.wrist).addScaledVector(pose.up,-pose.length*.65);
    elbow.set(w*.72,-h*1.5,-.82);
    sleeveCurve.v0.copy(cuffStart);
    sleeveCurve.v1.copy(cuffStart).addScaledVector(pose.up,-.13);
    sleeveCurve.v2.copy(elbow).addScaledVector(pose.up,.16);
    sleeveCurve.v3.copy(elbow);
    sleeveRings.forEach((ring,i)=>{
      const u=i/16;sleeveCurve.getPoint(u,ring.centre);sleeveCurve.getTangent(u,tangent).normalize();
      side.copy(pose.right).addScaledVector(tangent,-pose.right.dot(tangent)).normalize();
      ring.normal.crossVectors(side,tangent).normalize();
      if(ring.normal.z<0){side.negate();ring.normal.negate();}
      ring.side.copy(side);ring.radius=pose.width*(.38+.29*u);ring.depth=pose.width*(.255+.22*u);
    });
    model.update(pose);
  }
  return {
    scene,camera,get visible(){return rig.visible;},
    get stats(){return {triangles:model.triangles,drawGroups:model.mesh.geometry.groups.length,updates};},
    resize(aspect){camera.aspect=aspect;camera.updateProjectionMatrix();lastState=null;},
    dispose(){
      rig.visible=false; model.mesh.geometry.dispose();
      for(const m of materials)m.dispose(); grain.dispose(); scene.clear(); lastState=null;
    },
    update(state){
      rig.visible=Boolean(state?.tracked&&state.points?.length===21);
      if(!rig.visible){lastState=null;return;}
      if(state===lastState)return;
      lastState=state;updatePose(state);updates++;
    },
  };
}
