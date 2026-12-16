'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),model=require('./beam_model.js');
const source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8'),config=model.config();
const dims=Object.fromEntries(config.sections.find(s=>s.id==='circle').dims.map(d=>[d.key,d.value]));
const interp=(xs,ys,x)=>{const t=x/xs.at(-1)*(xs.length-1),i=Math.min(Math.floor(t),xs.length-2);return ys[i]+(ys[i+1]-ys[i])*(t-i);};
for(const level of [4,5,6,7])for(const big of [true,false]){
 const request={level,L:1,material:'steel',section:'circle',dims,load_type:'point',big,P:300,w:0,M0:0,F:0,p_frac:.4,w_frac:0,m_frac:0,f_frac:0};
 const res=model.analyze(request),geometry={},state={level,trueScale:false};
 const bend={sec:{},vs:1,geo:{id:'solid'},linGeo:{id:'shaded'},base:[],ghost:{},
  edges:{geometry:{dispose(){}}},linBeam:{material:{}},linEdges:{geometry:{dispose(){}},material:{},computeLineDistances(){}}};
 const context=vm.createContext({res,state,bend,isRod:lv=>lv===4||lv===5,niceFloor:Math.floor,bent:()=>true,
  linAt:(key,x)=>interp(res.linear.x,res.linear[key],x),rodAt:(key,x)=>interp(res.rod.s,res.rod[key],x),css:name=>name,
  deform:(geo,base,centre)=>{geometry[geo.id]=[0,.5,1].map(centre);},
  THREE:{Color:class{constructor(value){this.value=value;}},EdgesGeometry:class{dispose(){}}}});
 let begin=source.indexOf('  function drawScale()');vm.runInContext(source.slice(begin,source.indexOf('  // ---------------------------------------------------------------------------',begin)),context);
 begin=source.indexOf('  const shownModels =');vm.runInContext(source.slice(begin,source.indexOf('  const mohrOf',begin))+'\nthis.primaryModel=primaryModel;',context);
 begin=source.indexOf('  function updateBend()');vm.runInContext(source.slice(begin,source.indexOf('    // Loads.',begin))+'\n}',context);
 context.updateBend();
 assert.equal(context.primaryModel(),'rod');assert.equal(context.drawScale(),1);
 assert.equal(geometry.solid.at(-1).x,res.rod.Rx.at(-1));assert.equal(geometry.solid.at(-1).y,res.rod.Ry.at(-1));
 assert.equal(geometry.shaded.at(-1).x,1);assert.equal(geometry.shaded.at(-1).y,res.linear.deflection.at(-1));
 assert.equal(bend.linBeam.material.color.value,'--lin');assert.equal(bend.linBeam.visible,true);
 // Section 7 must color the solid geometry from the rod stress field.
 if(level===7){
  let field;const nodes={};const $=key=>nodes[key]||=( {style:{}} );
  bend.geo.attributes={color:{count:1,setXYZ(){}}};bend.base=[.5,0,0];
  Object.assign(context,{$,STRESS_KINDS:{sigma:{name:'Normal stress',signed:true}},DIVERGING:['blue','red'],SEQUENTIAL:[],
   fieldOf:mdl=>mdl==='rod'?res.field_rod:res.field,stressKind:()=> 'sigma',fieldMax:()=>1e6,unitLabel:()=> 'MPa',numS:String,
   stressColor:()=>({r:1,g:0,b:0}),clamp:(v,lo,hi)=>Math.max(lo,Math.min(hi,v)),MODEL_NAMES:{rod:'Rod model',lin:'Simple theory'},
   fieldAt:(kind,x,y,f)=>{field=f;return 0;}});
  begin=source.indexOf('  function paintStress()');vm.runInContext(source.slice(begin,source.indexOf('  function updateCut()',begin)),context);
  context.paintStress();assert.equal(field,res.field_rod);assert.ok($('#cbarTitle').textContent.includes('Rod model'));
 }
}
const fallback=vm.createContext({res:{},state:{},isRod:()=>false});
let begin=source.indexOf('  const primaryModel =');vm.runInContext(source.slice(begin,source.indexOf('  const mohrOf',begin))+'\nthis.primaryModel=primaryModel;',fallback);
assert.equal(fallback.primaryModel(),'lin');
console.log('Visualizer model checks passed: solid rod and shaded simple geometry at true scale in lessons 4–7, rod stress colors, and missing-rod fallback.');
