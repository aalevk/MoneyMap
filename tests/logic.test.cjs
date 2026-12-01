// Tests the project's real validation and calculation functions without a browser.
// This does not substitute for an end-to-end UI test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const logicOnly = source.slice(0, source.indexOf('function loadState()'));
const ctx = vm.createContext({ Intl, Date, Number, Math, String, Set, Object, Array, Error });
vm.runInContext(logicOnly + '\nthis.check = { validateState, isValidDate, round, blankState };', ctx);
const { validateState, isValidDate, round, blankState } = ctx.check;
const clone = x => JSON.parse(JSON.stringify(x));
function sample() {
 return { transactions: [{ id:'t1',type:'expense',amount:250.50,date:'2026-11-15',description:'Продукты',category:'food'}], budgets:{'2026-11':{food:1000}}, goals:[{id:'g1',name:'Поездка',target:10000,saved:2000}] };
}
test('empty state is valid', () => assert.equal(validateState(blankState()).transactions.length,0));
test('correct state passes validation', () => assert.equal(validateState(sample()).transactions[0].amount,250.5));
test('invalid date rejected including 29 February in a non-leap year', () => {assert.equal(isValidDate('2026-02-29'),false); assert.equal(isValidDate('2024-02-29'),true);});
test('negative transaction amount rejected', () => { const s=sample();s.transactions[0].amount=-5;assert.throws(()=>validateState(s), /некорректная операция/);});
test('duplicate transaction ID rejected', () => {const s=sample();s.transactions.push({...s.transactions[0]});assert.throws(()=>validateState(s),/некорректная операция/);});
test('unknown category rejected', () => {const s=sample();s.transactions[0].category='fake'; assert.throws(()=>validateState(s),/некорректная операция/);});
test('invalid goal oversaving rejected', () => {const s=sample();s.goals[0].saved=11000; assert.throws(()=>validateState(s),/финансовая цель/);});
test('invalid budget month rejected', () => {const s=sample();s.budgets={'2026-13':{food:1}}; assert.throws(()=>validateState(s),/месячных лимитов/);});
test('rounding to kopecks',()=>assert.equal(round(123.456),123.46));
test('malformed imported structure rejected', () => assert.throws(()=>validateState({transactions:[]}),/Неправильная структура/));
test('zero transaction amount rejected', () => {
  const state = sample();
  state.transactions[0].amount = 0;
  assert.throws(() => validateState(state), /некорректная операция/);
});

test('transaction without a description can be saved and imported', () => {
  const state = sample();
  state.transactions[0].description = '';
  assert.equal(validateState(clone(state)).transactions[0].description, '');
});