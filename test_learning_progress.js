const assert = require('node:assert/strict');
const learning = require('./learning_progress.js');

assert.equal(learning.highestUnlocked({}, 7), 0);
assert.equal(learning.highestUnlocked({ 1: true, 2: true }, 7), 0);
assert.equal(learning.highestUnlocked({ 0: true, 1: true, 3: true }, 7), 2);
for (let level = 0; level <= 7; level++) {
  assert.equal(learning.canVisit('explore', {}, level, 7), true);
  assert.equal(learning.canVisit('challenge', {}, level, 7), level === 0);
}
assert.equal(learning.canVisit('challenge', { 0: true }, 1, 7), true);
assert.equal(learning.canVisit('challenge', { 0: true }, 2, 7), false);
for (const invalid of [-1, 8, NaN, 0.5, '1']) assert.equal(learning.canVisit('explore', {}, invalid, 7), false);

const tasks = [
  { options: ['wrong', 'right'], answer: 1 },
  { find: ['fixed', 'free'] },
  { actions: ['view:side', 'section'] },
  { text: 'Read the explanation.' },
];
const record = { answers: { 0: 0, 1: ['fixed', 'fixed'] }, actions: {} };
assert.equal(learning.taskComplete(tasks[0], record, 0), false);
assert.equal(learning.taskComplete(tasks[1], record, 1), false);
assert.equal(learning.levelComplete(tasks, record), false);
record.answers[0] = 1;
record.answers[1] = ['fixed', 'free'];
record.actions[2] = { 'view:side': true };
assert.equal(learning.taskComplete(tasks[2], record, 2), false);
record.actions[2].section = true;
assert.equal(learning.levelComplete(tasks, record), false);
record.actions[3] = { acknowledged: true };
assert.equal(learning.levelComplete(tasks, record), true);
assert.equal(learning.nextIncompleteTask(tasks, record, 3), null);
record.actions[2].section = false;
assert.equal(learning.nextIncompleteTask(tasks, record, 1), 2);
assert.equal(learning.nextIncompleteTask(tasks, record, 3), 2);
record.actions[2].section = true;
const restored = JSON.parse(JSON.stringify(record));
assert.equal(learning.levelComplete(tasks, restored), true);

const done = {};
for (let level = 0; level <= 7; level++) {
  assert.equal(learning.highestUnlocked(done, 7), level);
  done[level] = true;
}
assert.equal(learning.highestUnlocked(done, 7), 7);
console.log('Learning progression checks passed: Explore access, sequential locks, correct answers, find targets, actions, acknowledgement, and saved progress.');

// Exercise the actual Help handlers and the central navigation guard.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const welcome = html.slice(html.indexOf('<div id="welcome"'), html.indexOf('<div id="recap"'));
assert.equal((welcome.match(/<button\b/g) || []).length, 4);
for (const id of ['skipTour', 'challengeBtn', 'openDocumentation', 'startBtn']) assert.ok(welcome.includes(`id="${id}"`));

const nodes = {};
const node = selector => (nodes[selector] ||= {
  hidden: true, listeners: {}, classes: new Set(),
  addEventListener(event, handler) { this.listeners[event] = handler; },
  focus() { this.focused = true; }, scrollIntoView() {},
  classList: { add(name) { node(selector).classes.add(name); }, remove(name) { node(selector).classes.delete(name); } },
});
let tour = null;
let restoreRequested = false;
let analyses = 0;
const context = vm.createContext({
  $: node, BeamLearning: learning, progress: {mode: 'explore', challenge: {done: {0: true}, levels: {}}},
  clearTimeout() {}, taskAdvanceTimer: null,
  state: {level: 7}, MAX_LEVEL: 7, reduceMotion: true,
  closeWelcome(withTour) { tour = withTour; }, endTour() {}, closePopover() {}, showWelcome() {},
  saveProgress() {}, updateRail() {},
  setTasksOpen(open) { context.state.tasksOpen = open; },
  restoreExample(run) { assert.equal(run, false); restoreRequested = true; },
  setView(view, redraw) { assert.equal(view, 'iso'); assert.equal(redraw, false); },
  setLevel(level) { context.state.level = level; },
  setPlotExpanded(on) { assert.equal(on, false); },
});
const handlersStart = source.indexOf("  $('#startBtn').addEventListener('click'");
vm.runInContext(source.slice(handlersStart, source.indexOf("  $('#coachNext').addEventListener", handlersStart)), context);
node('#challengeBtn').listeners.click();
assert.equal(context.progress.mode, 'challenge');
assert.equal(context.state.level, 0);
assert.equal(context.state.tasksOpen, true);
assert.equal(Object.keys(context.progress.challenge.done).length, 0);
assert.equal(restoreRequested, true);
node('#skipTour').listeners.click();
assert.equal(context.progress.mode, 'explore');
assert.equal(context.state.tasksOpen, false);
node('#startBtn').listeners.click();
assert.equal(tour, true);
node('#openDocumentation').listeners.click();
assert.equal(node('#documentationPanel').hidden, false);
assert.equal(node('#right').classes.has('documentation-open'), true);

Object.assign(context, {
  document: {body: {dataset: {}}}, history: {replaceState() {}},
  LEVELS: Array.from({length: 8}, (_, i) => ({name: `Level ${i}`, goal: 'Goal', tasks: [{}]})),
  closeReportWorkspace() {}, LEARN: {}, isRod: () => false, fillLoadOptions() {}, applyMode() {}, renderTabs() {}, markNew() {},
  analyze() { analyses += 1; },
  inChallenge: () => context.progress.mode === 'challenge',
  completedLevels: () => context.progress.challenge.done,
  canVisitLevel: level => learning.canVisit(context.progress.mode, context.progress.challenge.done, level, 7),
});
const navigationStart = source.indexOf('  function setLevel(n)');
vm.runInContext(source.slice(navigationStart, source.indexOf('  // --- Welcome screen', navigationStart)), context);
context.progress.mode = 'challenge';
context.state.level = 0;
assert.equal(context.setLevel(7), false);
assert.equal(context.state.level, 0);
assert.equal(analyses, 0);
context.progress.challenge.done[0] = true;
context.setLevel(1);
assert.equal(context.state.level, 1);
context.progress.mode = 'explore';
context.setLevel(7);
assert.equal(context.state.level, 7);
console.log('Help flow checks passed: exactly four options, fresh Challenge, open Explore, unchanged tour/documentation, and guarded direct navigation.');

// A direct Finish call must not unlock a level with incomplete earlier tasks.
context.progress.mode = 'challenge';
context.progress.challenge.done = {};
context.state.level = 0;
const incomplete = {answers: {}, actions: {}};
Object.assign(context, {
  levelProgress: () => incomplete,
  RECAP: {0: ['Completed']},
});
const finishStart = source.indexOf('  function finishLevel(');
vm.runInContext(source.slice(finishStart, source.indexOf("  $('#recapStay').addEventListener", finishStart)), context);
context.finishLevel(0);
assert.equal(context.progress.challenge.done[0], undefined);
incomplete.actions[0] = {acknowledged: true};
context.finishLevel(0);
assert.equal(context.progress.challenge.done[0], true);
assert.equal(node('#recap').hidden, false);
node('#recapNext').onclick();
assert.equal(context.state.level, 1);
console.log('Completion checks passed: finishing is blocked until all tasks are complete, then the next level opens.');

// Load the browser's actual progress initialization to check storage isolation.
let stored = JSON.stringify({tasksVersion: 2, mode: 'explore', done: {0: true, 1: true}, 0: {i: 1, answers: {0: 'explore'}}});
function loadBrowserProgress() {
  const browser = vm.createContext({
    BeamLearning: learning, MAX_LEVEL: 7, PROGRESS_KEY: 'beamExplorer.progress', state: {level: 0, tasksOpen: true}, renderLesson() {},
    localStorage: {getItem() {return stored;}, setItem(key, value) {stored = value;}},
  });
  vm.runInContext(source.slice(source.indexOf('  const LEVELS ='), source.indexOf('  const PROGRESS_KEY =')), browser);
  vm.runInContext(source.slice(source.indexOf('  const ACTION_REQUIREMENTS ='), source.indexOf('  progress.seen ='))
    + '\nthis.flow = {progress, levelProgress, canVisitLevel, saveProgress};', browser);
  return browser.flow;
}
const flow = loadBrowserProgress();
assert.equal(flow.levelProgress(0).answers[0], 'explore');
flow.progress.mode = 'challenge';
assert.equal(flow.canVisitLevel(1), false);
assert.equal(flow.levelProgress(0).answers[0], undefined);
flow.levelProgress(0).answers[0] = ['fixed', 'free'];
flow.progress.challenge.done[0] = true;
flow.saveProgress();
const reload = loadBrowserProgress();
assert.equal(reload.progress.mode, 'challenge');
assert.equal(reload.canVisitLevel(1), true);
assert.equal(reload.canVisitLevel(2), false);
assert.deepEqual(Array.from(reload.levelProgress(0).answers[0]), ['fixed', 'free']);
reload.progress.mode = 'explore';
assert.equal(reload.levelProgress(0).answers[0], 'explore');
console.log('Reload checks passed: Challenge mode and unlocks persist; Explore answers do not count toward Challenge.');

// Run the real Level 0 tasks through their view, section, size and length handlers.
const autoNodes = {};
const autoNode = selector => (autoNodes[selector] ||= {
  value: '', dataset: {}, attrs: {}, listeners: {}, disabled: false, hidden: true,
  classList: {add() {}, remove() {}, toggle() {}},
  setAttribute(key, value) {this.attrs[key] = value;},
  addEventListener(event, handler) {this.listeners[event] = handler;}, focus() {}, closest() {return null;},
});
const pending = new Map();
let timer = 0;
const auto = vm.createContext({
  $: autoNode, BeamLearning: learning, MAX_LEVEL: 7, PROGRESS_KEY: 'beamExplorer.progress',
  state: {level: 0, tasksOpen: true, L: 1, section: 'circle', dims: {circle: {r: 0.025}}},
  localStorage: {getItem() {return JSON.stringify({tasksVersion: 2, mode: 'challenge'});}, setItem() {}},
  setTimeout(callback, delay) {assert.equal(delay, 650); pending.set(++timer, callback); return timer;},
  clearTimeout(id) {pending.delete(id);},
  document: {querySelectorAll() {return [];}},
  FOCUS: {}, PART_NAMES: {fixed: 'Fixed end', free: 'Free end'}, lessonMiss: null,
  clamp: (value, min, max) => Math.min(Math.max(value, min), max),
  shown: value => value, unitLabel: () => 'm', factor: () => 1,
  remember() {}, analyze() {}, updateRail() {}, setWarning() {}, fitCamera() {}, updateBend() {}, renderDimInputs() {},
  lenSlider: autoNode('#lenSlider'), lenInput: autoNode('#lenInput'),
  matSelect: autoNode('#matSelect'), secSelect: autoNode('#secSelect'),
});
vm.runInContext(source.slice(source.indexOf('  const LEVELS ='), source.indexOf('  const PROGRESS_KEY =')), auto);
vm.runInContext(source.slice(source.indexOf('  const ACTION_REQUIREMENTS ='), source.indexOf('  progress.seen ='))
  + '\nthis.flow = {progress, levelProgress, canVisitLevel, taskComplete}; this.actualTasks = LEVELS;', auto);
vm.runInContext(source.slice(source.indexOf('  function renderLesson()'), source.indexOf("  $('#lessonOpts').addEventListener")), auto);
vm.runInContext(source.slice(finishStart, source.indexOf("  $('#recapStay').addEventListener", finishStart)), auto);
auto.setLevel = level => {assert.equal(auto.flow.canVisitLevel(level), true); auto.state.level = level; auto.renderLesson();};
vm.runInContext(source.slice(source.indexOf('  function setView('), source.indexOf('  function renderDimInputs()')), auto);
const lengthHandlers = source.indexOf("  lenSlider.addEventListener('input'");
vm.runInContext(source.slice(lengthHandlers, source.indexOf('  // --- Dragging in the 3D view', lengthHandlers)), auto);
const answersStart = source.indexOf("  $('#lessonOpts').addEventListener('click'");
vm.runInContext(source.slice(answersStart, source.indexOf('  // --- Level finished', answersStart)), auto);
assert.equal(auto.actualTasks[0].tasks.length, 10);
assert.equal(auto.actualTasks[0].tasks.every(task => task.actions && !task.options && !task.find), true);
function clickNext() {
  assert.equal(pending.size, 0, 'Completion must not schedule automatic advancement');
  assert.equal(autoNode('#taskNext').disabled, false);
  autoNode('#taskNext').listeners.click();
}
function chooseSection(kind) {auto.secSelect.value = kind; auto.secSelect.listeners.change();}
function changeRadius(value) {
  autoNode('#dims').listeners.input({target: {dataset: {key: 'r'}, value: String(value), parentElement: autoNode('#radiusBox')}});
}
function completeLevelZero(radius) {
  auto.renderLesson();
  auto.setView('top'); assert.equal(pending.size, 0); // Wrong action cannot complete task 1.
  for (const view of ['front', 'top', 'side', 'iso']) {
    const index = auto.flow.levelProgress(0).i;
    auto.setView(view);
    assert.equal(auto.flow.levelProgress(0).i, index, 'A completed action must stay on its task until Next');
    clickNext();
  }
  chooseSection('circle'); assert.equal(pending.size, 0); // Task 5 specifically requires Square.
  for (const kind of ['square', 'rectangle', 'tube']) {chooseSection(kind); clickNext();}
  chooseSection('circle'); assert.equal(pending.size, 0); // Circle alone is insufficient.
  changeRadius(0); assert.equal(pending.size, 0); // Invalid dimensions cannot complete the task.
  changeRadius(radius); clickNext();
  auto.lenSlider.value = '1.4'; auto.lenSlider.listeners.input(); clickNext();
  auto.lenInput.value = '2'; auto.lenInput.listeners.input(); assert.equal(pending.size, 0);
  auto.lenInput.value = '1'; auto.lenInput.listeners.input(); clickNext();
  assert.equal(auto.state.level, 1);
  assert.equal(autoNode('#recap').hidden, true); // Finish opens the next level without a blocking recap.
}
completeLevelZero(0.03);
assert.equal(auto.flow.progress.challenge.done[0], true);
assert.equal(auto.flow.canVisitLevel(1), true);
assert.equal(auto.flow.canVisitLevel(2), false);
auto.flow.progress.mode = 'explore';
auto.state.level = 0;
completeLevelZero(0.04);
assert.equal(auto.flow.progress.done[0], true);
assert.equal(auto.flow.canVisitLevel(7), true);
console.log('Level 0 interaction checks passed: all 10 real tasks, incorrect-action rejection, manual Next progression, Finish level opening Level 1, and optional Explore tasks.');

// Correct quiz answers and click targets also wait for Next.
auto.flow.progress.mode = 'challenge';
auto.state.level = 1;
auto.flow.progress.seen = {};
auto.currentTask = () => auto.actualTasks[auto.state.level].tasks[auto.flow.levelProgress(auto.state.level).i];
auto.pickPart = () => 'free';
auto.renderLesson();
const findStart = source.indexOf('  function tryFind(e)');
vm.runInContext(source.slice(findStart, source.indexOf('  let drag = null;', findStart)), auto);
auto.tryFind({}); clickNext();
assert.equal(auto.flow.levelProgress(1).i, 1);
vm.runInContext("recordTaskAction('drag:P');", auto); clickNext();
function answer(option) {
  autoNode('#lessonOpts').listeners.click({target: {closest(selector) {return selector === '[data-opt]' ? {dataset: {opt: String(option)}} : null;}}});
}
answer(0); assert.equal(pending.size, 0); assert.equal(autoNode('#taskNext').disabled, true);
answer(1); assert.equal(auto.flow.levelProgress(1).i, 2); clickNext();
answer(2); clickNext();
answer(2); clickNext();
assert.equal(auto.flow.progress.challenge.done[1], true);
assert.equal(auto.state.level, 2);
assert.equal(auto.flow.canVisitLevel(3), false);
console.log('Quiz checks passed: correct actions wait for Next; wrong answers stay blocked; Finish level opens Level 2.');

stored = JSON.stringify({mode: 'challenge', done: {0: true}, 0: {i: 3}, challenge: {done: {0: true, 1: true}, levels: {0: {i: 3, answers: {}}}}});
const migrated = loadBrowserProgress();
assert.equal(migrated.progress.tasksVersion, 2);
assert.equal(migrated.levelProgress(0).i, 0);
assert.equal(migrated.canVisitLevel(1), false);
assert.equal(migrated.progress.done[0], undefined);
console.log('Task update checks passed: old saved Level 0 questions/completion are reset so the new task list starts at its first task.');
