'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
const nodes={};
const $=selector=>nodes[selector]||=( {value:'',textContent:'',attributes:{},classList:{hidden:false,toggle(name,value){if(name==='tab-hidden')this.hidden=value;}},setAttribute(name,value){this.attributes[name]=value;}} );
const state={level:4,L:2,P:350,w:600,M:50,F:1000,dims:{circle:{r:.03}},loadType:{4:'combined',5:'moment'},ypt:-.5,theta:31,cut:.4};
const context=vm.createContext({$,state,res:{use_f:true,stress:{c_top:.02,c_bot:.03}},
 quantityText:(v,q)=>`${v} ${q==='length'?'m':'mm'}`,cutSlider:$('#cutSlider')});
let start=source.indexOf('  const TABSETS =');
vm.runInContext(source.slice(start,source.indexOf('  function pickTab',start)),context);
state.tab[4]='V';state.tab[5]='M';state.tab[6]='depth';
const snapshot=structuredClone(state);
for(const level of [4,5,1,2,3,6,7,4,5]) {
 state.level=level;context.renderTabs();
 const expected={1:'#plotCard',2:'#plotCard',3:'#pSfd',4:'#pRsfd',5:'#pRbmd',6:'#pDepth',7:'#pMap'}[level];
 const visible=Object.entries(nodes).filter(([key,node])=>key!=='#plotTabs'&&key!=='#cutSlider'&&!node.classList.hidden).map(([key])=>key);
 assert.deepEqual(visible,[expected],`Only the selected plot should show in level ${level}`);
}
for(const key of ['L','P','w','M','F','dims','loadType'])assert.deepEqual(state[key],snapshot[key]);
assert.equal(state.tab[4],'V');assert.equal(state.tab[5],'M');assert.equal(state.tab[6],'depth');
start=source.indexOf('  function drawMohrControls()');
vm.runInContext(source.slice(start,source.indexOf('  function drawMohrPanels',start)),context);
context.res.L=2;context.drawMohrControls();
assert.equal($('#heightValue').textContent,'-0.015 mm'); // Negative y uses the bottom half-height.
assert.equal($('#thetaValue').textContent,'31°');
assert.equal($('#cutX').textContent,'x = 0.8 m');
assert.equal($('#ySlider').attributes['aria-valuetext'],$ ('#heightValue').textContent);
// Check the physical direction and beam anchor for both theories and load signs.
start=source.indexOf('    bend.shearDirections.forEach');
const arrows=Array.from({length:2},()=>Array.from({length:9},()=>({userData:{set(len,down,tip,angle){this.result={len,down,tip,angle};}}})));
const physical=vm.createContext({bend:{shearDirections:arrows},L:2,lv:4,vs:2,sec:{w:.06},state:{shearDir:true},res:{rod:{}},
 isRod:()=>true,linAt:()=>200,rodAt:()=>-300,
 linCentre:()=>a=>({x:a,y:-.1,th:.4}),rodCentre:()=>a=>({x:a*.9,y:-.2,th:.3}),
 THREE:{Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z});}}}});
vm.runInContext(source.slice(start,source.indexOf('    // The length dimension',start)),physical);
for(const [index,group] of arrows.entries())for(const arrow of group){
 assert.ok(arrow.visible);const {tip,len,down,angle}=arrow.userData.result;
 assert.ok(Number.isFinite(tip.z));assert.equal(down,index===1);if(index===0)assert.equal(angle,0);
 const y=index===1?-.2:-.1,sign=index===1?-1:1;
 assert.ok(Math.abs(tip.y-Math.cos(angle)*sign*len-y)<1e-12); // Tail stays on the beam.
}
console.log('Navigation/control checks passed: plot visibility, remembered selections and loads, live Mohr labels, and shear arrow beam anchors/directions.');
// During lesson transitions, old results must not be drawn against the new tabs.
const transition=vm.createContext({bend:{},res:{level:5},state:{level:6}});
for(const [name,boundary] of [['updateBend','  // Level 3: place the cut'],['updateReadouts','  // Every plot uses the same frame']]) {
 const begin=source.indexOf(`  function ${name}()`),end=source.indexOf(boundary,begin);
 vm.runInContext(source.slice(begin,end),transition);
 transition[name](); // A stale lesson 5 result has none of the lesson 6/7 stress data.
 transition.state.level=7;transition[name]();transition.state.level=6;
}
console.log('Transition checks passed: stale results cannot redraw the destination lesson before its calculation completes.');
