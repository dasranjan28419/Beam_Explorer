/* Browser calculation engine. SI throughout; output contract matches beam_model.py.
 * Used only by calculation_worker.js in the UI, also importable by Node for tests. */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const CONFIG=node?require('./config.js'):root.BeamConfig;
const SPECS=node?require('./geometry.js'):root.BeamGeometry;
const expression=node?require('./expressions.js'):root.BeamExpression;
const rk45=node?require('./numerics.js'):root.BeamRK45;
const basic={P:1000,w:2000,M:0,F:0},stressLimits={P:1000,w:2000,M:1000,F:50000};
const linspace=(a,b,n)=>Array.from({length:n},(_,i)=>i===n-1?b:a+(b-a)/(n-1)*i);
const round=(a,d=6)=>a.map(v=>Number(v.toPrecision(d)));
const integrate=(x,y)=>{let s=0;return y.map((v,i)=>i?(s+=(v+y[i-1])/2*(x[i]-x[i-1])):0);};
function interp(x,xs,ys){
 if(x<=xs[0])return ys[0];if(x>=xs.at(-1))return ys.at(-1);
 let lo=0,hi=xs.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(xs[m]<=x)lo=m;else hi=m;}
 return ys[lo]+(x-xs[lo])/(xs[hi]-xs[lo])*(ys[hi]-ys[lo]);
}
function num(v,name,lo=-Infinity,hi=Infinity){
 if(typeof v!=='number'||!Number.isFinite(v))throw new Error(`${name} must be a number.`);
 if(v<lo||v>hi)throw new Error(`${name} must be between ${lo} and ${hi}.`);return v;
}
function polygonProperties(outer,holes=[]){
 let area=0,first=0,second=0;
 for(const [k,ring] of [outer,...holes].entries()){
  let a=0,q=0,i0=0;
  ring.forEach(([x1,y1],j)=>{const [x2,y2]=ring[(j+1)%ring.length],c=x1*y2-x2*y1;a+=c/2;q+=c*(y1+y2)/6;i0+=c*(y1*y1+y1*y2+y2*y2)/12;});
  const sign=Math.sign(a)*(k===0?1:-1);area+=sign*a;first+=sign*q;second+=sign*i0;
 }
 const cy=first/area;return {area,cy,I:second-area*cy*cy};
}
function sectionProperties(kind,dims){
 if(!Object.hasOwn(SPECS,kind))throw new Error(`Unknown cross-section '${kind}'.`);
 const spec=SPECS[kind],d={};
 for(const dim of CONFIG.sections.find(s=>s.id===kind).dims){
  const v=dims[dim.key];if(typeof v!=='number'||!Number.isFinite(v)||v<=0)throw new Error('Sizes must be positive numbers in metres, e.g. 0.05 m (= 5 cm).');
  if(v>2)throw new Error('That is over 2 m. Beam sections are usually a few centimetres, e.g. 0.05 m.');d[dim.key]=v;
 }
 const error=spec.check(d);if(error)throw new Error(error);
 const [outer,holes]=spec.build(d);return {outer,holes,area:spec.area(d),I:spec.inertia?spec.inertia(d):polygonProperties(outer,holes).I};
}
function spatialInput(req,key,def,name,L,quantity,positive=false){
 const unit=req[key+'_unit']??'MKS';if(!Object.hasOwn(CONFIG.units,unit))throw new Error('Unknown expression unit system.');
 if(!Object.hasOwn(req,key))return expression(String(def),name,L,positive);
 const factors=CONFIG.units[unit].factors,fn=expression(req[key],name,L/factors.length,positive);
 return x=>fn(x/factors.length)*factors[quantity];
}
function linearResponse(L,EI,P,w,M0=0,F=0,n=101){
 const x=linspace(0,L,n);
 return {x,deflection:x.map(x=>-P*x**2*(3*L-x)/(6*EI)-w*x**2*(6*L**2-4*L*x+x**2)/(24*EI)+M0*x**2/(2*EI)),
  slope:x.map(x=>-P*x*(2*L-x)/(2*EI)-w*x*(3*L**2-3*L*x+x**2)/(6*EI)+M0*x/EI),
  shear:x.map(x=>P+w*(L-x)),moment:x.map(x=>M0-P*(L-x)-w*(L-x)**2/2),axial:x.map(()=>F)};
}
function spatialLinearResponse(L,E,inertia,weight,P,M0=0,F=0,n=101){
 const fine=linspace(0,L,2001),w=fine.map(weight),wi=integrate(fine,w),xwi=integrate(fine,fine.map((x,i)=>x*w[i]));
 const shear=fine.map((x,i)=>P+wi.at(-1)-wi[i]);
 const moment=fine.map((x,i)=>M0-P*(L-x)-(xwi.at(-1)-xwi[i]-x*(wi.at(-1)-wi[i])));
 const slope=integrate(fine,fine.map((x,i)=>moment[i]/(E*inertia(x))));
 const vals={deflection:integrate(fine,slope),slope,shear,moment,axial:fine.map(()=>F)};
 if(!Object.values(vals).every(a=>a.every(Number.isFinite)))throw new Error('These properties give a result too large to calculate. Increase I(x) or reduce w(x).');
 const x=linspace(0,L,n);return {x,...Object.fromEntries(Object.entries(vals).map(([k,v])=>[k,x.map(x=>interp(x,fine,v))]))};
}
function rodResponse(L,E,I,P,w,M0=0,F=0,inertia=null,weight=null){
 const EI=E*I;
 const fun=inertia?(d,[M,V,N])=>{const ei=Math.max(E*inertia(L-d),1e-30);return [-V,-N*M/ei+weight(L-d),V*M/ei];}
  :(d,[k,V,N])=>[-V/EI,-N*k+w,V*k];
 const rows=rk45(fun,[inertia?M0:M0/EI,P,-F],L).reverse();
 const s=linspace(0,L,200).reverse().map(d=>L-d);
 const k=rows.map((r,i)=>inertia?r[0]/Math.max(E*inertia(s[i]),1e-30):r[0]);
 const phi=integrate(s,k),Rx=integrate(s,phi.map(Math.cos)),Ry=integrate(s,phi.map(Math.sin));
 const result={s,Rx,Ry,phi,shear:rows.map(r=>r[1]),axial:rows.map(r=>-r[2]),moment:rows.map((r,i)=>inertia?r[0]:EI*k[i])};
 if(!Object.values(result).every(a=>a.every(Number.isFinite)))throw new Error('The rod model could not be solved for these properties. Try a gentler variation.');return result;
}
const profileCache=new Map();
function sectionProfile(kind,dims){
 const key=kind+JSON.stringify(Object.entries(dims).sort());if(profileCache.has(key))return profileCache.get(key);
 const {outer,holes,I}=sectionProperties(kind,dims),{area,cy}=polygonProperties(outer,holes);
 const ymin=Math.min(...outer.map(p=>p[1])),ymax=Math.max(...outer.map(p=>p[1])),eps=(ymax-ymin)*1e-6;
 const fine=linspace(ymin+eps,ymax-eps,2001),b=fine.map(y=>{
  let width=0;
  for(const [k,ring] of [outer,...holes].entries()){
   let a=0,sum=0;
   ring.forEach(([x1,y1],j)=>{const [x2,y2]=ring[(j+1)%ring.length];a+=(x1*y2-x2*y1)/2;
    if((y1<=y&&y<y2)||(y2<=y&&y<y1))sum+=(y2>y1?1:-1)*(x1+(y-y1)*(x2-x1)/(y2-y1));});
   width+=Math.sign(a)*(k===0?1:-1)*sum;
  }
  return Math.max(width,0);
 });
 const integrand=b.map((v,i)=>v*(fine[i]-cy)),Q=Array(2001).fill(0);
 for(let i=1999;i>=0;i--)Q[i]=Q[i+1]+(integrand[i+1]+integrand[i])/2*(fine[i+1]-fine[i]);
 const prof={y:fine.map(y=>y-cy),b,Q,area,I,c_top:ymax-cy,c_bot:cy-ymin,cy_off:cy-(ymin+ymax)/2};
 if(profileCache.size>=64)profileCache.delete(profileCache.keys().next().value);profileCache.set(key,prof);return prof;
}
function shearFactor(prof,y){const b=interp(y,prof.y,prof.b);return b>1e-12?interp(y,prof.y,prof.Q)/b:0;}
function mohrState(sigma,tau,theta){
 const centre=sigma/2,radius=Math.hypot(sigma/2,tau),t=theta*Math.PI/180;
 return {sigma_x:sigma,tau_xy:tau,centre,radius,sigma1:centre+radius,sigma2:centre-radius,tau_max:radius,
 theta_p:radius>0?.5*Math.atan2(2*tau,sigma)*180/Math.PI:0,theta,
 sigma_t:centre+sigma/2*Math.cos(2*t)+tau*Math.sin(2*t),sigma_t2:centre-sigma/2*Math.cos(2*t)-tau*Math.sin(2*t),tau_t:-sigma/2*Math.sin(2*t)+tau*Math.cos(2*t)};
}
function pointStress(resp,prof,x,y,theta,inertia=null){
 const M=interp(x,resp.x,resp.moment),V=interp(x,resp.x,resp.shear),N=interp(x,resp.x,resp.axial),I=inertia?inertia(x):prof.I,A=prof.area;
 const sigma=N/A-M*y/I,tau=V*shearFactor(prof,y)/I,ys=linspace(prof.y[0],prof.y.at(-1),81);
 return {...mohrState(sigma,tau,theta),x,y,M,V,N,depth:{y:round(ys),sigma:round(ys.map(y=>N/A-M*y/I)),tau:round(ys.map(y=>V*shearFactor(prof,y)/I))}};
}
function stressField(resp,prof,inertia=null){
 const xs=linspace(resp.x[0],resp.x.at(-1),51),ys=linspace(prof.y[0],prof.y.at(-1),41);
 const sigma=[],tau=[],vm=[];
 for(const x of xs){
  const M=interp(x,resp.x,resp.moment),V=interp(x,resp.x,resp.shear),N=interp(x,resp.x,resp.axial),I=inertia?inertia(x):prof.I;
  const sig=ys.map(y=>N/prof.area-M*y/I),shear=ys.map(y=>V*shearFactor(prof,y)/I);
  sigma.push(round(sig,5));tau.push(round(shear,5));vm.push(round(sig.map((v,j)=>Math.sqrt(v*v+3*shear[j]**2)),5));
 }
 return {xs:round(xs),ys:round(ys),sigma,tau,vm};
}
function loadsInUse(level,type){
 if(level===1)return {P:true,w:false,M:false,F:false};if(level===2)return {P:false,w:true,M:false,F:false};
 if(level>=3){const both=type==='combined',full=both&&level>=5;return {P:type==='point'||both,w:type==='udl'||both,M:type==='moment'||full,F:type==='axial'||full};}
 return {P:false,w:false,M:false,F:false};
}
function loadLimits(level,EI,L){
 const up=v=>{const p=10**(Math.floor(Math.log10(v))-1);return Math.ceil(v/p-1e-9)*p;};
 if(level>=6)return {...stressLimits};if(level===4||level===5)return {P:up(.75*3*EI/L**2),w:up(.75*8*EI/L**3),M:level===5?up(.75*2*EI/L):0,F:level===5?up(Math.PI**2*EI/(4*L**2)):0};return {...basic};
}
const roundedObject=resp=>Object.fromEntries(Object.entries(resp).map(([k,a])=>[k,round(a)]));
function peaks(positions,quantities){return Object.fromEntries(Object.entries(quantities).map(([k,values])=>{
 let index=0;values.forEach((v,j)=>{if(Math.abs(v)>Math.abs(values[index]))index=j;});return [k,{value:values[index],magnitude:Math.abs(values[index]),position:positions[index]}];}));}
function analyze(req){
 const level=Math.trunc(num(req.level??0,'Level',0,7)),L=num(req.L,'Beam length',.1,10);
 const material=CONFIG.materials.find(m=>m.id===req.material);if(!material)throw new Error('Unknown material.');const E=material.E;
 const type=req.load_type??'point',allowed=level>=5?['point','udl','moment','axial','combined']:['point','udl','combined'];
 if(!allowed.includes(type))throw new Error("That type of load isn't part of this level.");
 const section=sectionProperties(req.section,req.dims??{}),calculated_I=section.I,advanced=req.advanced===true;
 let I=section.I;
 if(!advanced&&req.I_override!=null){I=num(req.I_override,'Second moment of area I');if(I<=0)throw new Error('Second moment of area I must be a positive number.');}
 const inertia=advanced?spatialInput(req,'i_expr',I,'I(x)',L,'inertia',true):null;
 if(advanced)I=inertia(0);const EI=E*I,big=level>=5&&!!(req.big??(level===5)),limits=loadLimits(big?5:level===5?6:level,EI,L),use=loadsInUse(level,type);
 const fraction=level===4||big;
 const get=(k,raw,frac,label)=>!use[k]?0:fraction?num(req[frac]??0,label,-1,1)*limits[k]:limits[k]?num(req[raw]??0,label,-limits[k],limits[k]):0;
 const P=get('P','P','p_frac','Force'),M0=get('M','M0','m_frac','End moment'),F=get('F','F','f_frac','Axial force');
 let w=get('w','w','w_frac','Load per metre'),activeWeight=null,lin,probeX,probeW,totalW;
 if(advanced){
  const weight=spatialInput(req,'w_expr',w,'w(x)',L,'dist_load');activeWeight=use.w?weight:()=>0;
  lin=spatialLinearResponse(L,E,inertia,activeWeight,P,M0,F);probeX=linspace(0,L,101);probeW=probeX.map(activeWeight);
  const fine=linspace(0,L,2001);totalW=integrate(fine,fine.map(activeWeight)).at(-1);w=totalW/L;
 }else lin=linearResponse(L,EI,P,w,M0,F);
 const unitP=advanced?spatialLinearResponse(L,E,inertia,()=>0,1).deflection:linearResponse(L,EI,1,0).deflection;
 const unitW=advanced?spatialLinearResponse(L,E,inertia,()=>1,0).deflection:linearResponse(L,EI,0,1).deflection;
 const pMax=use.P?limits.P:0,wMax=use.w?limits.w:0,mMax=use.M?limits.M:0,fMax=use.F?limits.F:0;
 const refTip=Math.abs(pMax*unitP.at(-1)+wMax*unitW.at(-1))+mMax*L**2/(2*EI)||Math.abs(basic.P*unitP.at(-1));
 const out={advanced,level,big,L,E,EI,P,w,M0,F,use_p:use.P,use_w:use.w,use_m:use.M,use_f:use.F,limits,
 section:{outer:section.outer,holes:section.holes,area:section.area,I,calculated_I},linear:roundedObject(lin),unit:{P:round(unitP),w:round(unitW)},
 ref:{tip:refTip,V:pMax+wMax*L,M:pMax*L+wMax*L**2/2+mMax,N:fMax}};
 if(advanced){
  out.spatial={x:round(probeX),I:round(probeX.map(inertia)),w:round(probeW),total_w:totalW,max_w:Math.max(...probeW.map(Math.abs))};
  out.ref.tip=Math.max(refTip,...lin.deflection.map(Math.abs));for(const [key,vals] of [['V',lin.shear],['M',lin.moment]])out.ref[key]=Math.max(out.ref[key],...vals.map(Math.abs));
 }
 let rod=null;
 if(level===4||level===5){
  rod=rodResponse(L,E,I,P,w,M0,F,inertia,activeWeight);out.rod=roundedObject(rod);
  out.peaks={linear:peaks(lin.x,{shape:lin.deflection,M:lin.moment,V:lin.shear,N:lin.axial}),rod:peaks(out.rod.s,{shape:out.rod.Ry,M:out.rod.moment,V:out.rod.shear,N:out.rod.axial})};
 }
 let prof;
 if(level>=6){
  prof={...sectionProfile(req.section,req.dims??{}),I};out.stress=Object.fromEntries(['area','I','c_top','c_bot','cy_off'].map(k=>[k,prof[k]]));
  try{rod=rodResponse(L,E,I,P,w,M0,F,inertia,activeWeight);out.rod=roundedObject(rod);}catch(e){out.rod_error=e.message;}
 }
 if(level===6){
  const x=num(req.cut??.5,'Point position',0,1)*L,yf=num(req.ypt??1,'Point height',-1,1),y=yf*(yf>=0?prof.c_top:prof.c_bot),theta=num(req.theta??0,'Element angle',-90,90);
  out.mohr=pointStress(lin,prof,x,y,theta,inertia);if(rod)out.mohr_rod=pointStress({...rod,x:rod.s},prof,x,y,theta,inertia);
 }
 if(level===7){out.field=stressField(lin,prof,inertia);if(rod)out.field_rod=stressField({...rod,x:rod.s},prof,inertia);}
 return out;
}
// Report calculations retain the original lesson's physical loads and limits.
// Add stress views to that snapshot rather than converting it into another lesson.
function report(req){
 const out=analyze(req),prof={...sectionProfile(req.section,req.dims),I:out.section.I};
 const inertia=out.advanced?spatialInput(req,'i_expr',out.section.I,'I(x)',out.L,'inertia',true):null;
 if(!out.rod){
  try{
   const weight=out.advanced&&out.use_w?spatialInput(req,'w_expr',out.w,'w(x)',out.L,'dist_load'):null;
   out.rod=roundedObject(rodResponse(out.L,out.E,out.section.I,out.P,out.w,out.M0,out.F,inertia,weight));
  }catch(error){out.rod_error=error.message;}
 }
 const x=num(req.cut??.5,'Point position',0,1)*out.L,yf=num(req.ypt??1,'Point height',-1,1);
 const y=yf*(yf>=0?prof.c_top:prof.c_bot),theta=num(req.theta??0,'Element angle',-90,90);
 out.mohr=pointStress(out.linear,prof,x,y,theta,inertia);
 out.field=stressField(out.linear,prof,inertia);
 if(out.rod){
  const rod={...out.rod,x:out.rod.s};
  out.mohr_rod=pointStress(rod,prof,x,y,theta,inertia);
  out.field_rod=stressField(rod,prof,inertia);
 }
 return out;
}
const api={config:()=>structuredClone(CONFIG),analyze,report,sectionProperties,linearResponse,spatialLinearResponse,rodResponse,sectionProfile,mohrState};
if(node)module.exports=api;else root.BeamModel=api;
})(globalThis);
