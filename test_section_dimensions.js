'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const context=vm.createContext({css:()=> '#778899',numL:v=>String(v*100),unitLabel:()=> 'cm'});
vm.runInContext(source.slice(source.indexOf('  function sectionDimensions('),source.indexOf('  function drawSectionPreview()')),context);
const cases={
 circle:{r:.025},square:{a:.05},rectangle:{b:.04,h:.08},tube:{R:.03,t:.004},
 box:{b:.05,h:.08,t:.005},ibeam:{h:.1,b:.06,tw:.006,tf:.008},
 tsection:{h:.08,b:.08,tw:.008,tf:.01},channel:{h:.1,b:.05,tw:.006,tf:.008},angle:{b:.06,h:.06,t:.006},
};
for(const [kind,d] of Object.entries(cases)){
 const marks=context.sectionDimensions(kind,d);
 assert.deepEqual(Array.from(marks,m=>m.key).sort(),Object.keys(d).sort(),`${kind}: every input has a dimension`);
 const w=d.a??d.b??2*(d.r??d.R),h=d.a??d.h??w;
 const sec={w,h};
 const markup=context.sectionDimensionMarkup(sec,kind,d,.002,.01);
 assert.ok(!/NaN|Infinity|undefined/.test(markup),kind);
 for(const {key,a,b} of marks){
  const measured=Math.hypot(b[0]-a[0],b[1]-a[1]);
  assert.ok(Math.abs(measured-d[key])<1e-14,`${kind}.${key}: line measures the correct feature`);
  assert.ok(markup.includes(`data-dimension="${key}"`));
  assert.ok(markup.includes(`${key} = ${d[key]*100} cm`));
 }
}
assert.ok(source.includes('<span title="${d.label}">${d.key}</span>'));
assert.ok(source.includes("input.setAttribute('aria-label', `${d.label} in ${unitLabel('length')}`)"));
assert.ok(html.includes('id="sectionDimensionLegend"'));
assert.ok(source.includes("$('#sectionDimensionLegend').innerHTML = sectionInfo(good.section).dims.map"));
console.log('Section dimensions passed: all nine shapes, every symbol, measured lengths, unit-aware values, short input labels and full-name legend.');
