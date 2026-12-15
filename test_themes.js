const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const themes = require('./themes.js');

const names = ['Classic (Current)', 'Aurora Clay', 'Coastal Ink', 'Terracotta Paper',
  'Citrus Slate', 'Ruby Fog', 'Midnight Mint', 'Sandstone Navy'];
assert.deepEqual(Object.keys(themes.presets), names);
assert.equal(themes.defaultTheme, 'Midnight Mint');
for (const name of names) {
  const light = themes.palette(name), dark = themes.palette(name, true), preset = themes.presets[name];
  assert.equal(light.bg, preset.bg);
  assert.equal(light.surface, preset.tab_selected_bg);
  assert.equal(light.ink, preset.text);
  assert.equal(light.accent, preset.accent);
  assert.equal(dark.bg, '#101820');
  assert.equal(dark.surface, '#1a2631');
  assert.equal(dark.accent, preset.accent);
  assert.equal(dark['accent-hover'], preset.accent_hover);
  for (const palette of [light, dark]) {
    for (const value of Object.values(palette)) assert.match(value, /^#[0-9a-f]{6}$/i);
  }
}
for (const invalid of ['unknown', 'constructor', null]) assert.deepEqual(themes.palette(invalid), themes.palette(themes.defaultTheme));

const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const themeCode = app.slice(app.indexOf("  const THEME_KEY ="), app.indexOf('  function syncInertiaInput()'));
function themeController(saved = null) {
  let stored = saved, builds = 0;
  const colors = new Map(), panelColors = new Map();
  const loadbar = {style: {setProperty(key, value) {panelColors.set(key, value);}}};
  const select = {value: '', addEventListener(event, fn) {this.change = fn;}};
  const context = vm.createContext({
    BeamThemes: themes, state: {advanced: false}, res: {}, good: {}, builtKey: 'old',
    $: selector => selector === '#loadbar' ? loadbar : select, css: key => colors.get(key), MOHR_COL: {}, closePopover() {},
    document: {documentElement: {style: {setProperty(key, value) {colors.set(key, value);}}, dataset: {}}},
    localStorage: {getItem() {return stored;}, setItem(key, value) {stored = value;}},
    buildScene() {builds++;}, drawSectionPreview() {}, updateSlenderness() {},
    analyze() {throw new Error('Theme changes must not recalculate the beam');},
  });
  vm.runInContext(themeCode, context);
  return {context, select, colors, panelColors, builds: () => builds, saved: () => stored};
}
const ui = themeController();
ui.context.applyTheme(false);
assert.equal(ui.select.value, 'Midnight Mint');
assert.equal(ui.builds(), 0);
ui.select.value = 'Ruby Fog'; ui.select.change();
assert.equal(ui.saved(), 'Ruby Fog');
assert.equal(ui.colors.get('--accent'), themes.presets['Ruby Fog'].accent);
assert.equal(ui.builds(), 1);
ui.context.state.advanced = true; ui.context.applyTheme(false);
assert.equal(ui.colors.get('--bg'), themes.presets['Ruby Fog'].bg);
assert.equal(ui.colors.get('--surface'), themes.presets['Ruby Fog'].tab_selected_bg);
assert.equal(ui.panelColors.get('--surface'), '#1a2631');
assert.equal(ui.panelColors.get('--ink'), themes.palette('Ruby Fog', true).ink);
assert.equal(ui.panelColors.get('--accent'), themes.presets['Ruby Fog'].accent);
ui.context.state.advanced = false; ui.context.applyTheme(false);
assert.equal(ui.colors.get('--bg'), themes.presets['Ruby Fog'].bg);
assert.equal(ui.panelColors.get('--surface'), themes.presets['Ruby Fog'].tab_selected_bg);
assert.equal(ui.context.MOHR_COL.th, themes.presets['Ruby Fog'].text);
const restored = themeController(ui.saved()); restored.context.applyTheme(false);
assert.equal(restored.select.value, 'Ruby Fog');
const invalidStored = themeController('constructor'); invalidStored.context.applyTheme(false);
assert.equal(invalidStored.select.value, 'Midnight Mint');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
assert.ok(html.includes('[data-advanced="true"] #loadbar {'));
assert.ok(!html.includes(':root[data-advanced="true"]'));
assert.ok(!html.includes('[data-advanced="true"] #view'));
assert.ok(!html.includes('[data-advanced="true"] button:hover'));
console.log('Theme checks passed: eight desktop presets, scoped Advanced dark panel, live redraw, persisted selection, and safe fallback.');
