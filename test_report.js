'use strict';
const assert=require('node:assert/strict'), model=require('./beam_model.js'), report=require('./report.js');
const config=model.config();
const dims=Object.fromEntries(config.sections.find(s=>s.id==='rectangle').dims.map(d=>[d.key,d.value]));
const base={level:5,L:1,material:'steel',section:'rectangle',dims,load_type:'combined',P:100,w:50,M0:20,F:50,p_frac:.1,w_frac:.05,m_frac:.05,f_frac:.05,cut:.37,ypt:-.4,theta:23};
const frozen=structuredClone(base), ordinary=model.analyze(base), data=model.report(base);
assert.deepEqual(base,frozen); // Reports cannot modify the active request.
for(const key of ['P','w','M0','F','L','E','linear','rod'])assert.deepEqual(data[key],ordinary[key]);
assert.equal(data.mohr.theta,23);assert.equal(data.mohr.x,.37);
assert.ok(data.mohr.y<0);assert.ok(data.field.vm.length>0);assert.ok(data.field_rod.vm.length>0);
for(const system of Object.keys(config.units)) {
 const html=report.build(data,{request:base,units:config.units[system],unitSystem:system,material:'Steel <test>',section:'Rectangle',created:'test date'});
 assert.ok(html.includes('Print / Save as PDF'));assert.ok(html.includes('window.print()'));
 assert.ok(html.includes('Steel &lt;test&gt;'));assert.ok(!html.includes('NaN'));assert.ok(!html.includes('undefined'));
 for(const title of ['Conditions','Bent shape','Deflection','Bending moment','Shear force','Axial force','Cross-section','Mohr’s circle','Stress element','Along section height','von Mises stress contour','Calculated values along the beam'])assert.ok(html.includes(title),title);
 assert.ok(!html.includes('<script src='));
}
const advanced={...base,level:7,advanced:true,i_expr:'3e-7*(1-.2*x/L)',w_expr:'500*(1-x/L)',i_expr_unit:'MKS',w_expr_unit:'MKS'};
const spatial=model.report(advanced),active=model.analyze(advanced);
assert.deepEqual(spatial.linear,active.linear);assert.deepEqual(spatial.spatial,active.spatial);
const html=report.build(spatial,{request:advanced,units:config.units.MKS,unitSystem:'MKS',material:'Steel',section:'Rectangle',created:'test'});
assert.ok(html.includes('Spatial second moment of area'));assert.ok(html.includes('Distributed loading'));
const fallback=structuredClone(data);delete fallback.rod;delete fallback.field_rod;delete fallback.mohr_rod;fallback.rod_error='Solver <unavailable>';
const fallbackHTML=report.build(fallback,{request:base,units:config.units.MKS,unitSystem:'MKS',created:'test'});
assert.ok(fallbackHTML.includes('Solver &lt;unavailable&gt;'));assert.ok(fallbackHTML.includes('Simple theory'));
console.log('Report checks passed: original physical loads retained, spatial properties, both models, fallback, all plot families, units, printable markup and escaped text.');

for(let level=0;level<=7;level++) {
 const request={...base,level},result=model.report(request),original=model.analyze(request);
 for(const key of ['P','w','M0','F','linear'])assert.deepEqual(result[key],original[key],`Lesson ${level}: ${key}`);
 assert.ok(result.mohr&&result.field);
}
assert.throws(()=>model.report({...base,L:-1}));
// Exercise report dispatch through the actual browser worker, including importScripts.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
let reply;const worker=vm.createContext({structuredClone});worker.self=worker;
worker.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.join(__dirname,file),'utf8'),worker));
worker.postMessage=value=>{reply=value;};worker.importScripts('calculation_worker.js');
worker.onmessage({data:{id:42,type:'report',request:base}});
assert.equal(reply.id,42);assert.equal(reply.ok,true);assert.equal(reply.data.P,data.P);
const withView=report.build(data,{request:base,units:config.units.MKS,unitSystem:'MKS',created:'test',viewImage:'data:image/png;base64,AAAA',viewLabel:'Front',drawScale:1});
assert.ok(withView.includes('Current beam view'));
console.log('All lesson snapshots and actual worker report dispatch passed.');

// Pair the matching theories, and place every numeric table after every plot.
const pairedHTML=report.build(data,{request:base,units:config.units.MKS,unitSystem:'MKS',created:'test'});
assert.equal((pairedHTML.match(/class="report-pair"/g)||[]).length,6);
const appendix=pairedHTML.indexOf('<div id="valueTables">');
assert.ok(appendix>pairedHTML.lastIndexOf('</svg>'));
assert.ok(pairedHTML.indexOf('<table>')>appendix);
for(const title of ['Mohr’s circle comparison','Normal stress σ contour comparison','Shear stress τ contour comparison','von Mises stress contour comparison','Plot maxima and positions'])assert.ok(pairedHTML.includes(title));
assert.ok(pairedHTML.includes('both models share this color scale'));
// Known peaks ensure maximum value, maximum magnitude and coordinates stay distinct.
const fixture=structuredClone(data);fixture.linear.deflection.fill(0);fixture.linear.deflection[5]=-.123;
fixture.field.sigma.forEach(row=>row.fill(3e6));fixture.field.sigma[2][3]=-20e6;fixture.field.sigma[4][5]=12e6;
const peakHTML=report.build(fixture,{request:base,units:config.units.MKS,unitSystem:'MKS',created:'test'});
const fmt=v=>Number(v.toPrecision(6)).toLocaleString('en-US',{maximumSignificantDigits:6});
assert.ok(peakHTML.includes(`maximum magnitude = 123 (signed value -123) at Position x / rod arc length s (m): ${fmt(fixture.linear.x[5])}`));
assert.ok(peakHTML.includes(`Maximum = 12 MPa at x / s = ${fmt(fixture.field.xs[4])} m, y = ${fmt(fixture.field.ys[5]*1000)} mm`));
assert.ok(peakHTML.includes(`maximum magnitude = 20 MPa (signed value -20 MPa) at x / s = ${fmt(fixture.field.xs[2])} m, y = ${fmt(fixture.field.ys[3]*1000)} mm`));
console.log('Comparison and extrema checks passed: paired models, common scales, tables after plots, signed/absolute peaks and their positions.');
