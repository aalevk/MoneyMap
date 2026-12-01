const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

function startApp(state, clock = Date) {
  const elements = new Map();
  const documentEvents = {};
  let stored = JSON.stringify(state);
  let writes = 0;
  function element(selector) {
    if (!elements.has(selector)) {
      const classes = new Set();
      elements.set(selector, {
        value: '', hidden: true, events: {}, classes,
        classList: {
          toggle(name, enabled) {
            if (enabled) classes.add(name);
            else classes.delete(name);
          },
        },
        addEventListener(name, handler) { this.events[name] = handler; },
        setAttribute(name, value) { this[name] = value; },
        removeAttribute(name) { delete this[name]; },
        focus() {},
        reset() {},
        showModal() { this.open = true; },
        close() { this.open = false; },
      });
    }
    return elements.get(selector);
  }
  element('#filter-type').value = 'all';
  vm.runInNewContext(source, {
    Date: clock,
    document: {
      querySelector: element,
      querySelectorAll: selector => selector === '[data-open-transaction]' ? [element(selector)] : [],
      addEventListener: (name, handler) => { documentEvents[name] = handler; },
    },
    localStorage: {
      getItem: () => stored,
      setItem: (key, value) => { stored = value; writes++; },
    },
    confirm: () => true,
    setTimeout() {},
    clearTimeout() {},
  });
  return { element, documentEvents, readState: () => JSON.parse(stored), writeCount: () => writes };
}

for (const saved of [999, 999.50, 1000]) {
  test(`goal with ${saved} of 1000 rubles uses the actual saved amount`, () => {
    const { element, documentEvents, readState } = startApp({
      transactions: [], budgets: {}, goals: [{ id: 'g1', name: 'Поездка', target: 1000, saved }],
    });
    const goals = element('#goals-list');
    const reached = saved === 1000;
    assert.match(goals.innerHTML, reached ? /100% собрано/ : /99% собрано/);
    assert.equal(goals.innerHTML.includes('Цель достигнута!'), reached);
    assert.equal(/data-contribute="g1"[^>]*\bdisabled\b/.test(goals.innerHTML), reached);

    if (!reached) {
      assert.match(goals.innerHTML, saved === 999 ? /Осталось 1 ₽/ : /Осталось 0,5 ₽/);
      const button = { dataset: { contribute: 'g1' } };
      documentEvents.click({ target: { closest: selector => selector === '[data-contribute]' ? button : null } });
      assert.equal(element('#contribute-dialog').open, true);
      element('#contribute-amount').value = String(1000 - saved);
      element('#contribute-form').events.submit({ preventDefault() {} });
      assert.equal(readState().goals[0].saved, 1000);
      assert.match(goals.innerHTML, /Цель достигнута!/);
      assert.match(goals.innerHTML, /data-contribute="g1"[^>]*\bdisabled\b/);
    }
  });
}

test('invalid period restores the last valid selection and displays an error', () => {
  const state = {
    transactions: [{ id: 't1', type: 'expense', amount: 350, date: '2026-11-10', description: '', category: 'food' }],
    budgets: {},
    goals: [],
  };
  const { element, readState } = startApp(state);
  const field = element('#month-select');
  function select(month) {
    field.value = month;
    field.events.change({ target: field });
  }
  select('2026-11');
  assert.equal(element('#stat-expense').textContent, '350 ₽');

  select('2026-13');
  assert.equal(field.value, '2026-11');
  assert.equal(element('#stat-expense').textContent, '350 ₽');
  const notice = element('#notice');
  assert.equal(notice.hidden, false);
  assert.equal(notice.classes.has('error'), true);
  assert.match(notice.textContent, /ГГГГ-ММ.*01 до 12/);
  assert.deepEqual(readState(), state);

  select('2026-12');
  assert.equal(field.value, '2026-12');
  assert.equal(element('#stat-expense').textContent, '0 ₽');
});

class TransactionTestClock extends Date {
  constructor(...args) {
    super(...(args.length ? args : [2026, 11, 31, 23, 30]));
  }
}

test('the labeled edit button updates the existing operation and its monthly totals', () => {
  const food = { id: 'food-tx', type: 'expense', category: 'food', amount: 500, date: '2026-12-29', description: 'Продукты' };
  const transport = { ...food, id: 'transport-tx', category: 'transport', description: 'Проезд' };
  const state = { transactions: [food, transport], budgets: { '2026-12': { food: 400 } }, goals: [] };
  const { element, documentEvents, readState } = startApp(state, TransactionTestClock);
  const list = element('#transaction-list');
  const edit = list.innerHTML.match(/<button\b[^>]*data-edit-tx="(food-tx)"[^>]*>Изменить<\/button>/);
  assert.ok(edit, 'the food operation has a visible edit label');
  const editButton = { dataset: { editTx: edit[1] } };
  documentEvents.click({ target: { closest: selector => selector === '[data-edit-tx]' ? editButton : null } });

  assert.equal(element('#transaction-dialog').open, true);
  assert.equal(element('#transaction-id').value, food.id);
  assert.equal(element('#tx-amount').value, 500);
  assert.equal(element('#tx-category').value, food.category);
  assert.equal(element('#tx-description').value, food.description);
  assert.equal(element('#tx-date').value, food.date);
  assert.equal(element('#stat-expense').textContent.replace(/\s/g, ''), '1000₽');
  assert.match(element('#budgets-list').innerHTML, /Лимит превышен/);
  element('#tx-amount').value = '350';
  element('#transaction-form').events.submit({ preventDefault() {} });

  const edited = { ...food, amount: 350 };
  assert.equal(element('#transaction-dialog').open, false);
  assert.deepEqual(readState().transactions, [transport, edited]);
  assert.equal(element('#stat-expense').textContent, '850 ₽');
  assert.doesNotMatch(element('#budgets-list').innerHTML, /Лимит превышен/);

  const deleteButton = { dataset: { deleteTx: transport.id } };
  assert.match(list.innerHTML, /data-delete-tx="transport-tx"/);
  documentEvents.click({ target: { closest: selector => selector === '[data-delete-tx]' ? deleteButton : null } });
  assert.deepEqual(readState().transactions, [edited]);
  assert.doesNotMatch(list.innerHTML, /data-edit-tx="transport-tx"/);
  assert.equal(element('#stat-expense').textContent, '350 ₽');
  assert.match(element('#category-chart').innerHTML, /Еда<\/span><strong>100%/);

  const reloaded = startApp(readState(), TransactionTestClock);
  assert.deepEqual(reloaded.readState(), { ...state, transactions: [edited] });
  assert.match(reloaded.element('#transaction-list').innerHTML, /Продукты/);
  assert.equal(reloaded.element('#stat-expense').textContent, '350 ₽');
});

for (const [type, category] of [['income', 'salary'], ['expense', 'food']]) {
  for (const action of ['create', 'edit']) {
    for (const [relativeDate, date] of [
      ['today', '2026-12-31'],
      ['past', '2026-12-30'],
      ['future', '2027-01-01'],
    ]) {
      test(`${action} ${type} with a ${relativeDate} date`, () => {
        const existing = { id: 'existing', type, category, amount: 350, date: '2026-12-29', description: '' };
        const legacy = { ...existing, id: 'legacy', date: '2027-01-02' };
        const state = { transactions: [existing, legacy], budgets: {}, goals: [] };
        const { element, documentEvents, readState, writeCount } = startApp(state, TransactionTestClock);
        const dialog = element('#transaction-dialog');
        const dateField = element('#tx-date');
        const dateError = element('#tx-date-error');

        if (action === 'edit') {
          const button = { dataset: { editTx: existing.id } };
          documentEvents.click({ target: { closest: selector => selector === '[data-edit-tx]' ? button : null } });
        } else {
          element('[data-open-transaction]').events.click();
        }
        assert.equal(dialog.open, true);
        element('#tx-type').value = type;
        element('#tx-category').value = category;
        element('#tx-amount').value = '450';
        const submit = () => element('#transaction-form').events.submit({ preventDefault() {} });
        dateField.value = date;
        submit();

        if (relativeDate === 'future') {
          assert.equal(writeCount(), 0, 'future dates must not reach storage');
          assert.deepEqual(readState(), state);
          assert.equal(dialog.open, true);
          assert.equal(dateError.hidden, false);
          assert.equal(dateField['aria-invalid'], 'true');
          assert.equal(dateField['aria-describedby'], 'tx-date-error');

          dateField.value = '2026-12-31';
          dateField.events.input();
          assert.equal(dateError.hidden, true);
          assert.equal(dateField['aria-invalid'], undefined);
          assert.equal(dateField['aria-describedby'], undefined);
          submit();
        }

        assert.equal(dialog.open, false);
        assert.equal(writeCount(), 1);
        const { transactions } = readState();
        const saved = transactions.at(-1);
        assert.deepEqual(saved, { ...existing, id: saved.id, amount: 450, date: dateField.value });
        if (action === 'edit') {
          assert.equal(saved.id, existing.id);
          assert.deepEqual(transactions.slice(0, -1), [legacy]);
        } else {
          assert.notEqual(saved.id, existing.id);
          assert.deepEqual(transactions.slice(0, -1), [existing, legacy]);
        }
      });
    }
  }
}
