'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const model=require('./beam_model.js'),source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
const config=model.config(),section=config.sections.find(s=>s.id==='circle');
const state={level:5,L:1,material:'steel',section:'circle',dims:{circle:Object.fromEntries(section.dims.map(d=>[d.key,d.value]))},
 P:300,w:500,M:20,F:100,cut:.4,ypt:.5,theta:17,big:true,advanced:false,iExpr:'',wExpr:'',iUnit:'MKS',wUnit:'MKS',manualI:null,
 loadType:{3:'point',4:'udl',5:'combined'},frac:{4:{P:.1,w:.1,M:0,F:0},5:{P:.15,w:.1,M:.05,F:-.02}}};
const context=vm.createContext({state});
vm.runInContext(source.slice(source.indexOf('  const loadLevel ='),source.indexOf('  const levelFromHash ='))+source.slice(source.indexOf('  function requestBody()'),source.indexOf('  const net =')),context);
for(const big of [true,false])for(const type of ['point','udl','moment','axial','combined']){
 state.big=big;state.loadType[5]=type;const results=[];
 for(const level of [5,6,7,6,5]){state.level=level;results.push(model.analyze(context.requestBody()));}
 for(const result of results.slice(1))for(const key of ['P','w','M0','F','limits','linear','rod'])assert.deepEqual(result[key],results[0][key],`${big?'Large':'Everyday'} ${type}: ${key}`);
}
// Execute the actual load handler: an edit in lesson 6 must reach both other lessons.
const elements={};const $=id=>elements[id]||={value:'',parentElement:{classList:{add(){},remove(){}}}};
state.level=6;state.big=true;state.loadType[5]='combined';
const res=model.analyze(context.requestBody());
Object.assign(context,{$,res,CONFIG:config,LOAD_INPUTS:{P:[$('#slider'),$('#input')]},factor:()=>1,shown:v=>v,
 loadQuantity:()=> 'force',remember(){},recordTaskAction(){},analyze(){},unitLabel:()=> 'N',num:String,setWarning:msg=>{throw Error(msg);}});
vm.runInContext(source.slice(source.indexOf('  function setLoad(kind'),source.indexOf("  forceSlider.addEventListener('input'")),context);
context.setLoad('P',res.limits.P*.23,$('#input'));
for(const level of [5,6,7]){state.level=level;assert.equal(model.analyze(context.requestBody()).P,res.limits.P*.23);}
state.big=false;state.level=7;context.setLoad('P',420,$('#input'));
for(const level of [5,6,7]){state.level=level;assert.equal(model.analyze(context.requestBody()).P,420);}
assert.equal(state.frac[4].P,.1);assert.equal(state.loadType[4],'udl');
console.log('Shared load checks passed: actual UI requests/edits, all load types, both load sizes, identical forces/moments, ranges and responses across lessons 5–7.');
