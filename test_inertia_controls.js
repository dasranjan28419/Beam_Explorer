'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
const elements=new Map();
function element(id){
 if(!elements.has(id))elements.set(id,{value:'',disabled:false,events:{},setAttribute(){},addEventListener(event,fn){this.events[event]=fn;},parentElement:{classList:{add(){},remove(){}}}});
 return elements.get(id);
}
let analyses=0;
const context=vm.createContext({
 $:element,state:{advanced:true,manualI:null,iExpr:'3e-7*(1+x/L)',iUnit:'MKS',units:'IPS'},
 res:{section:{I:3e-7,calculated_I:4e-7}},
 document:{activeElement:null},spatialTimer:1,clearTimeout(){},setTimeout(fn){fn();return 2;},
 factor:()=>.0254**4,shown:value=>value/(.0254**4),unitLabel:()=> 'in⁴',
 convertedExpression:(value,from,to)=>from===to?value:String(Number(value)/(.0254**4)),
 remember(){},analyze(){analyses++;},setWarning(){throw new Error('Unexpected invalid input');},
});
vm.runInContext(source.slice(source.indexOf('  function syncInertiaInput()'),source.indexOf('  function syncAdvanced()')),context);
vm.runInContext(source.slice(source.indexOf("  $('#inertiaInput').addEventListener('input'"),source.indexOf("  const loadSelect =")),context);
// Advanced mode keeps both the numeric constant and calculated action available.
context.syncInertiaInput();assert.equal(element('#inertiaInput').disabled,false);assert.equal(element('#calculatedInertiaBtn').disabled,false);
element('#calculatedInertiaBtn').events.click();
assert.equal(context.state.iExpr,'4e-7');assert.equal(context.state.iUnit,'MKS');assert.equal(context.state.manualI,null);
assert.equal(Number(element('#inertiaExpr').value)*.0254**4,4e-7);
assert.equal(Number(element('#inertiaInput').value),Number((4e-7/.0254**4).toPrecision(12)));
// Editing the numeric value changes the actual I(x) request, including units.
element('#inertiaInput').value='2';element('#inertiaInput').events.input({target:element('#inertiaInput')});
assert.equal(Number(context.state.iExpr),2*.0254**4);assert.equal(context.state.manualI,2*.0254**4);
assert.equal(element('#inertiaExpr').value,'2');
// Expression edits after using calculated I remain authoritative.
vm.runInContext(source.slice(source.indexOf("  for (const [id, key] of [['#inertiaExpr'"),source.indexOf('  const lenSlider =')),context);
element('#inertiaExpr').value='2*(1+x/L)';element('#inertiaExpr').events.input();
assert.equal(context.state.iExpr,'2*(1+x/L)');assert.equal(context.state.iUnit,'IPS');
context.syncInertiaInput();assert.equal(context.state.iExpr,'2*(1+x/L)');
// Returning to calculated I leaves the nonuniform load untouched.
context.state.wExpr='100*x/L';element('#calculatedInertiaBtn').events.click();assert.equal(context.state.wExpr,'100*x/L');
context.state.advanced=false;context.syncInertiaInput();assert.equal(element('#calculatedInertiaBtn').disabled,true);
context.state.manualI=1e-7;context.syncInertiaInput();assert.equal(element('#calculatedInertiaBtn').disabled,false);
element('#calculatedInertiaBtn').events.click();assert.equal(context.state.manualI,null);
assert.equal(element('#calculatedInertiaBtn').disabled,true);assert.ok(analyses>=4);
console.log('Inertia controls passed: Advanced calculated constant, editable constant, unit conversion, later expression edits, unchanged loading, and Basic reset.');
