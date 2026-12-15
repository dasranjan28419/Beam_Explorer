const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

assert.ok(!html.includes('--plot-tools-height'));
assert.ok(html.includes('.plots-tools { flex: 0 0 auto;'));
assert.ok(html.includes('grid-template-rows: var(--result-panel-height) minmax(0, 1fr)'));
assert.ok(!html.includes('id="modelPick"'));
assert.ok(!html.includes('<button data-model='));
assert.ok(!source.includes('state.model'));
assert.ok(html.includes('#mohrCard .pair.compare { position: relative; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }'));
assert.ok(html.includes('border-left: 0; padding-left: 0;'));
assert.ok(html.includes('#mohrCard .pair.compare::before'));
const context = vm.createContext({
  axisUnits: (title, format) => ({title, format}),
  num: value => String(value), css: () => '#334455',
});
vm.runInContext(source.slice(source.indexOf('  const FRAME ='), source.indexOf('  // Levels 0-2:'))
  + '\nthis.frame = FRAME;', context);
const {l, r, t, b} = context.frame;
assert.equal(l, 68);
const svg = context.chartFrame({w: 600, h: 400, xTicks: [0, 1], yTicks: [0, 1],
  sx: x => l + x * (600-l-r), sy: y => 400-b-y*(400-t-b), xTitle: 'Position (m)', yTitle: 'Force (N)'});
assert.ok(svg.includes('x="62"')); // Tick labels are six pixels from the plot boundary.
assert.ok(svg.includes('rotate(-90 12 '));
assert.ok(svg.includes('width="510"')); // More usable plot width after reducing the margin.

const nodes = {};
const $ = selector => nodes[selector] ||= {style: {}, classList: {toggle() {}}};
const views = ['lin', 'rod'].map(model => ({dataset: {model}, hidden: true,
  querySelector() {return {hidden: true, textContent: ''};}, querySelectorAll() {return [];}}));
Object.assign(context, {$, document: {querySelectorAll() {return views;}}, res: {rod_error: 'Try a smaller load.'}});
const modelsStart = source.indexOf('  const shownModels =');
vm.runInContext(source.slice(modelsStart, source.indexOf('  // Round tick marks', modelsStart)), context);
for (const panel of [['#pMohr', 'mohr'], ['#pMap', 'map']]) {
  const ready = context.showViews(...panel, () => true);
  assert.deepEqual(Array.from(ready), ['lin', 'rod']);
  assert.equal(views.every(view => !view.hidden), true);
}
const fallback = context.showViews('#pMohr', 'mohr', model => model === 'lin');
assert.deepEqual(Array.from(fallback), ['lin']);
assert.equal(views[1].hidden, false); // Keep the rod column and display its solver message.
console.log('Plot checks passed: unused header space removed, tighter y-axis margins, fixed outer panel, both theories always visible, and missing-result fallback.');
