'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ui=require('./report_ui.js');
const nodes={};
const $=id=>nodes[id]||=( {hidden:false,disabled:false,open:false,attributes:{},listeners:{},
 classList:{add(){},remove(){}},setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this[k];},
 addEventListener(k,fn){this.listeners[k]=fn;},focus(){this.focused=true;},
 showModal(){this.open=true;},close(){this.open=false;this.listeners.close();}} );
let resolve,reject,prints=0,requests=0;
$('#reportPreview').contentWindow={focus(){},print(){prints++;}};
ui.mount({$,snapshot:()=>({request:{P:123},embedded:true}),
 generate:req=>{assert.equal(req.P,123);requests++;return new Promise((yes,no)=>{resolve=yes;reject=no;});},
 build:()=>'<html>report</html>'});
async function run(){
 $('#reportLevel').listeners.click();assert.equal($('#reportWorkspace').open,true);assert.ok($('#printReport').hidden);
 const first=$('#createReport').listeners.click();assert.equal($('#createReport').disabled,true);assert.equal($('#reportLoading').hidden,false);
 await $('#createReport').listeners.click();assert.equal(requests,1); // No duplicate requests.
 resolve({});await first;assert.ok($('#printReport').hidden); // Wait for the iframe to render.
 $('#reportPreview').onload();assert.equal($('#printReport').hidden,false);assert.equal($('#reportLoading').hidden,true);
 $('#printReport').listeners.click();assert.equal(prints,1);
 $('#closeReport').listeners.click();assert.equal($('#reportWorkspace').open,false);
 $('#reportLevel').listeners.click();assert.ok($('#reportPreview').hidden);assert.ok($('#printReport').hidden);
 const second=$('#createReport').listeners.click();$('#closeReport').listeners.click();resolve({});await second;
 assert.ok($('#printReport').hidden);assert.equal($('#reportLoading').hidden,true); // Closed requests do not reopen the overlay.
 $('#reportLevel').listeners.click();const failed=$('#createReport').listeners.click();reject(new Error('Calculation failed'));await failed;
 assert.ok($('#reportStatus').textContent.includes('Calculation failed'));assert.equal($('#createReport').disabled,false);assert.ok($('#printReport').hidden);
 const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
 assert.ok(!/arrow keys|focused slider|slider focused/i.test(html));
 assert.ok(html.includes('<dialog id="reportWorkspace"'));assert.ok(html.includes('#reportWorkspace::backdrop'));
 console.log('Report overlay checks passed: modal, loading, preview readiness, print target, retries, close/reopen and simple descriptions.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
