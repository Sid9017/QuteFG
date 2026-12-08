import {Vector3} from 'three';

// Attach the transient X-ray drawing to the same joints used by the 3D hurt pose.
export function drawShockSkeleton(ctx,root,camera){
  const {width,height}=ctx.canvas;
  // Use actual projected length at the victim, not an orthographic frustum height.
  const centre=root.getWorldPosition(new Vector3());
  const unit=height*.5*Math.abs(centre.clone().add(new Vector3(0,1,0)).project(camera).y-centre.project(camera).y);
  function point(joint,x=0,y=0,z=0){
    const node=root.getObjectByName('Bowser'+joint);
    const v=node.localToWorld(new Vector3(x,y,z)).project(camera);
    return [(v.x+1)*width/2,(1-v.y)*height/2];
  }
  const ivory='#fff2bd', shadow='#c3a6c9';
  function bone(a,b,thickness,color=ivory){
    ctx.strokeStyle=color;ctx.lineWidth=thickness*unit;ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();
  }
  function polygon(points,color){
    ctx.fillStyle=color;ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();
  }
  for(const side of ['L','R']){
    const limbColor=side==='L'?shadow:ivory;
    const shoulder=point('Arm'+side), elbow=point('Forearm'+side);
    bone(shoulder,elbow,.055,limbColor);bone(elbow,point('Forearm'+side,0,-.32,.04),.05,limbColor);
    const knee=point('Foot'+side,0,.30,-.04), ankle=point('Foot'+side,0,.08,.06);
    bone(point('Body',side==='L'?-.24:.24,.19,0),knee,.06,limbColor);
    bone(knee,ankle,.05,limbColor);bone(ankle,point('Foot'+side,0,.06,.23),.045,limbColor);
  }
  bone(point('Body',0,.17,-.15),point('Body',0,.91,-.16),.07);
  for(let i=0;i<4;i++){
    const y=.84-i*.13,a=point('Body',0,y,-.16),b=point('Body',0,y-.045,.28),c=point('Body',0,y-.105,.20);
    bone(a,b,.045);bone(b,c,.04);
  }
  const skull=points=>points.map(([z,y])=>point('Head',0,y,z));
  polygon(skull([[-.22,.20],[-.15,.31],[.10,.33],[.28,.17],[.29,.08],[.46,.05],[.50,-.04],[.41,-.11],[.33,-.09],[.30,-.17],[.25,-.10],[.04,-.12],[-.17,-.07]]),ivory);
  polygon(skull([[.03,.18],[.16,.22],[.22,.15],[.16,.06],[.05,.08]]),'#32233a');
  polygon(skull([[.37,.015],[.44,0],[.41,-.04]]),'#32233a');
  bone(point('Jaw',0,-.06,0),point('Jaw',0,-.07,.30),.045);
}
