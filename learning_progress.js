/* Shared progression rules for the browser and the Node checks. */
(function (root) {
  function highestUnlocked(done, maxLevel) {
    let level = 0;
    while (level < maxLevel && done[level] === true) level += 1;
    return level;
  }
  function canVisit(mode, done, level, maxLevel) {
    return Number.isInteger(level) && level >= 0 && level <= maxLevel
      && (mode !== 'challenge' || level <= highestUnlocked(done, maxLevel));
  }
  function taskComplete(task, record, index) {
    const answer = (record.answers || {})[index];
    if (task.options) return answer === task.answer;
    if (task.find) return Array.isArray(answer) && task.find.every(id => answer.includes(id));
    const actions = (record.actions || {})[index] || {};
    if (task.actions) return task.actions.every(action => actions[action] === true);
    return actions.acknowledged === true;
  }
  function levelComplete(tasks, record) {
    return tasks.every((task, index) => taskComplete(task, record, index));
  }
  function nextIncompleteTask(tasks, record, current) {
    if (!taskComplete(tasks[current], record, current)) return current;
    for (let index = current + 1; index < tasks.length; index++) {
      if (!taskComplete(tasks[index], record, index)) return index;
    }
    for (let index = 0; index < current; index++) {
      if (!taskComplete(tasks[index], record, index)) return index;
    }
    return null;
  }
  const api = { highestUnlocked, canVisit, taskComplete, levelComplete, nextIncompleteTask };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BeamLearning = api;
})(globalThis);
