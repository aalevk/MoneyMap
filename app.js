'use strict';

// MoneyMap intentionally has no server: data stays in this browser's localStorage.
const STORAGE_KEY = 'moneymap-v1';
const EXPENSE_CATEGORIES = [
  { id: 'food', name: 'Еда', icon: '◉', color: '#8589f5' },
  { id: 'transport', name: 'Транспорт', icon: '↗', color: '#58c7d5' },
  { id: 'home', name: 'Дом', icon: '⌂', color: '#f3bb77' },
  { id: 'entertainment', name: 'Развлечения', icon: '✦', color: '#ef8fa8' },
  { id: 'health', name: 'Здоровье', icon: '✚', color: '#78d3ab' },
  { id: 'other', name: 'Другое', icon: '•••', color: '#9ba9c3' },
];
const INCOME_CATEGORIES = [
  { id: 'salary', name: 'Зарплата', icon: '↗', color: '#64d8af' },
  { id: 'stipend', name: 'Стипендия', icon: '◈', color: '#64d8af' },
  { id: 'gift', name: 'Подарки', icon: '✦', color: '#64d8af' },
  { id: 'other_income', name: 'Другое', icon: '+', color: '#64d8af' },
];
const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const money = (amount) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(amount)} ₽`;
const localDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthOf = (date) => date.slice(0, 7);
const numberOK = (v, zeroAllowed = false) => typeof v === 'number' && Number.isFinite(v) && v <= 1e9 && (zeroAllowed ? v >= 0 : v > 0);
const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const safe = (value) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const categoryById = (id) => ALL_CATEGORIES.find(c => c.id === id);
const categoryName = (id) => categoryById(id)?.name || 'Неизвестная категория';
const uuid = () => globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function blankState() { return { transactions: [], budgets: {}, goals: [] }; }
function isValidDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}
function validateState(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !Array.isArray(obj.transactions) || !Array.isArray(obj.goals) || !obj.budgets || typeof obj.budgets !== 'object' || Array.isArray(obj.budgets)) throw new Error('Неправильная структура файла.');
  if (obj.transactions.length > 10000 || obj.goals.length > 1000 || Object.keys(obj.budgets).length > 1200) throw new Error('Файл содержит слишком много записей.');
  const txIds = new Set(), goalIds = new Set();
  for (const t of obj.transactions) {
    if (!t || typeof t.id !== 'string' || !t.id || txIds.has(t.id) || !['income', 'expense'].includes(t.type) || !numberOK(t.amount) || !isValidDate(t.date) || typeof t.description !== 'string' || t.description.length > 100 || !(t.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).some(c => c.id === t.category)) throw new Error('В файле найдена некорректная операция.');
    txIds.add(t.id);
  }
  for (const [month, limits] of Object.entries(obj.budgets)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !limits || typeof limits !== 'object' || Array.isArray(limits)) throw new Error('Неправильный формат месячных лимитов.');
    for (const [key, amount] of Object.entries(limits)) if (!EXPENSE_CATEGORIES.some(c => c.id === key) || !numberOK(amount, true)) throw new Error('Некорректная сумма лимита.');
  }
  for (const g of obj.goals) {
    if (!g || typeof g.id !== 'string' || !g.id || goalIds.has(g.id) || typeof g.name !== 'string' || !g.name.trim() || g.name.length > 60 || !numberOK(g.target) || !numberOK(g.saved, true) || g.saved > g.target) throw new Error('В файле найдена некорректная финансовая цель.');
    goalIds.add(g.id);
  }
  return obj;
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? validateState(JSON.parse(raw)) : blankState();
  } catch (error) {
    console.warn('Не удалось прочитать сохранённые данные:', error);
    return blankState();
  }
}
let state = loadState();
let selectedMonth = localDate().slice(0, 7);
let currentPage = 'dashboard';
let noticeTimeout;
function notify(message, isError = false) {
  const element = $('#notice');
  element.textContent = message;
  element.classList.toggle('error', isError);
  element.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { element.hidden = true; }, 4800);
}
function commit(next = state) {
  try {
    const validated = validateState(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(validated));
    state = validated;
    render();
    return true;
  } catch (error) {
    notify(error.name === 'QuotaExceededError' ? 'Хранилище браузера заполнено. Экспортируйте данные.' : error.message || 'Не удалось сохранить данные.', true);
    return false;
  }
}
function txForMonth() { return state.transactions.filter(t => monthOf(t.date) === selectedMonth); }
function spentByCategory(id) { return round(txForMonth().filter(t => t.type === 'expense' && t.category === id).reduce((sum, t) => sum + t.amount, 0)); }
function monthStats() {
  const all = txForMonth();
  const income = round(all.filter(t => t.type === 'income').reduce((sum, t) => sum + t.amount, 0));
  const expense = round(all.filter(t => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0));
  return { income, expense, balance: round(income - expense) };
}
function renderStats() {
  const { income, expense, balance } = monthStats();
  $('#stat-income').textContent = money(income);
  $('#stat-expense').textContent = money(expense);
  $('#stat-balance').textContent = money(balance);
  $('#stat-balance').classList.toggle('negative', balance < 0);
}
function renderChart() {
  const groups = EXPENSE_CATEGORIES.map(c => ({ ...c, value: spentByCategory(c.id) })).filter(c => c.value > 0).sort((a, b) => b.value - a.value);
  const total = monthStats().expense;
  if (!total) { $('#category-chart').innerHTML = '<div class="empty" style="width:100%"><div><strong>Пока нет расходов</strong><br>Добавьте первую операцию, чтобы увидеть диаграмму.</div></div>'; return; }
  let start = 0;
  const slices = groups.map(c => { const end = start + c.value / total * 100; const piece = `${c.color} ${start}% ${end}%`; start = end; return piece; });
  $('#category-chart').innerHTML = `<div class="donut" role="img" aria-label="Структура расходов по категориям" style="background:conic-gradient(${slices.join(',')})"><div class="donut-hole"><small>Расходы</small><strong>${safe(money(total))}</strong></div></div><div class="legend">${groups.map(c => `<div class="legend-row"><span><i class="dot" style="background:${c.color}"></i>${safe(c.name)}</span><strong>${Math.round(c.value / total * 100)}%</strong></div>`).join('')}</div>`;
}
function budgetRow(cat) {
  const limit = state.budgets[selectedMonth]?.[cat.id];
  if (limit === undefined) return '';
  const spent = spentByCategory(cat.id);
  const percentage = limit === 0 ? (spent > 0 ? 100 : 0) : spent / limit * 100;
  const fillClass = spent > limit ? 'over' : percentage >= 85 ? 'warning' : '';
  return `<div class="budget-row"><div class="budget-row-head"><span>${safe(cat.name)}</span><strong>${safe(money(spent))} / ${safe(money(limit))}</strong></div><div class="progress" role="progressbar" aria-valuenow="${Math.min(100, Math.round(percentage))}" aria-valuemin="0" aria-valuemax="100" aria-label="Бюджет: ${safe(cat.name)}"><div class="progress-fill ${fillClass}" style="width:${Math.min(100, Math.max(0, percentage))}%"></div></div></div>`;
}
function renderBudgetPreview() {
  const cats = EXPENSE_CATEGORIES.filter(c => state.budgets[selectedMonth]?.[c.id] !== undefined);
  $('#budget-preview').innerHTML = cats.length ? cats.slice(0, 4).map(budgetRow).join('') : '<div class="empty"><div><strong>Лимиты ещё не установлены</strong><br>Откройте раздел «Бюджет».</div></div>';
}
function renderBudgets() {
  $('#budgets-list').innerHTML = EXPENSE_CATEGORIES.map(c => {
    const limit = state.budgets[selectedMonth]?.[c.id];
    const spent = spentByCategory(c.id);
    const warning = limit !== undefined && spent > limit ? '<small style="color:#fb8794">Лимит превышен</small>' : '';
    return `<div class="budget-edit-row"><div><div class="category-name"><span style="color:${c.color}">●</span> ${safe(c.name)}</div><small>Потрачено: ${safe(money(spent))}${limit !== undefined ? ' · Лимит: ' + safe(money(limit)) : ' · Лимит не задан'}</small>${warning}</div><input aria-label="Лимит на ${safe(c.name)} в рублях" id="budget-${c.id}" type="number" min="0" max="1000000000" step="0.01" placeholder="Не задан" value="${limit === undefined ? '' : limit}"><button class="secondary-button" type="button" data-save-budget="${c.id}">Сохранить</button></div>`;
  }).join('');
}
function transactionRow(t, controls = false) {
  const cat = categoryById(t.category);
  const date = new Date(`${t.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  return `<div class="tx-row"><div class="tx-icon ${t.type === 'income' ? 'income' : ''}">${safe(cat?.icon || '•')}</div><div class="tx-body"><strong>${safe(t.description.trim() || categoryName(t.category))}</strong><small>${safe(categoryName(t.category))} · ${safe(date)}</small></div><div class="tx-amount ${t.type === 'income' ? 'income' : ''}">${t.type === 'income' ? '+' : '−'}${safe(money(t.amount))}</div>${controls ? `<div class="tx-actions"><button class="icon-button" data-edit-tx="${safe(t.id)}" type="button" title="Редактировать" aria-label="Редактировать операцию">✎</button><button class="icon-button" data-delete-tx="${safe(t.id)}" type="button" title="Удалить" aria-label="Удалить операцию">×</button></div>` : ''}</div>`;
}
function renderTransactions() {
  const all = txForMonth().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  $('#recent-list').innerHTML = all.length ? all.slice(0, 5).map(t => transactionRow(t)).join('') : '<div class="empty"><div><strong>Операций пока нет</strong><br>Добавьте доход или расход.</div></div>';
  const catSelect = $('#filter-category');
  const previous = catSelect.value;
  catSelect.innerHTML = '<option value="all">Все категории</option>' + ALL_CATEGORIES.map(c => `<option value="${c.id}">${safe(c.name)}${INCOME_CATEGORIES.includes(c) ? ' (доход)' : ''}</option>`).join('');
  catSelect.value = ALL_CATEGORIES.some(c => c.id === previous) ? previous : 'all';
  const type = $('#filter-type').value;
  const category = catSelect.value;
  const result = all.filter(t => (type === 'all' || t.type === type) && (category === 'all' || t.category === category));
  $('#transaction-count').textContent = `Записей: ${result.length}`;
  $('#transaction-list').innerHTML = result.length ? result.map(t => transactionRow(t, true)).join('') : '<div class="empty"><div><strong>Ничего не найдено</strong><br>Попробуйте изменить фильтры или добавить операцию.</div></div>';
}
function renderGoals() {
  $('#goals-list').innerHTML = state.goals.length ? state.goals.map(g => {
    const reached = g.saved >= g.target;
    const pct = reached ? 100 : Math.min(99, Math.round(g.saved / g.target * 100));
    return `<article class="goal-card"><div class="goal-card-header"><h2>${safe(g.name)}</h2><button class="icon-button" type="button" data-delete-goal="${safe(g.id)}" aria-label="Удалить цель ${safe(g.name)}" title="Удалить цель">×</button></div><div class="goal-number">${safe(money(g.saved))} <small>из ${safe(money(g.target))}</small></div><div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Прогресс ${safe(g.name)}"><div class="progress-fill" style="width:${pct}%;${reached ? 'background:#4fd1a5' : ''}"></div></div><div class="goal-meta"><span>${pct}% собрано</span><span>${reached ? 'Цель достигнута!' : 'Осталось ' + safe(money(round(g.target - g.saved)))}</span></div><div class="goal-actions"><span class="stat-hint">${reached ? 'Поздравляем!' : 'Двигайтесь к цели'}</span><button class="secondary-button" type="button" data-contribute="${safe(g.id)}" ${reached ? 'disabled' : ''}>＋ Пополнить</button></div></article>`;
  }).join('') : '<div class="empty" style="grid-column:1/-1"><div><strong>У вас пока нет финансовых целей</strong><br>Создайте первую цель, чтобы отслеживать накопления.</div></div>';
}
function render() { renderStats(); renderChart(); renderBudgetPreview(); renderBudgets(); renderTransactions(); renderGoals(); }
function switchPage(name) {
  if (!['dashboard', 'transactions', 'budgets', 'goals'].includes(name)) return;
  currentPage = name;
  $$('.page').forEach(el => el.classList.toggle('active', el.id === `page-${name}`));
  $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === name));
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function updateCategoryOptions(type, value) {
  const list = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  $('#tx-category').innerHTML = list.map(c => `<option value="${c.id}">${safe(c.name)}</option>`).join('');
  if (list.some(c => c.id === value)) $('#tx-category').value = value;
}
function clearTransactionDateError() {
  $('#tx-date-error').hidden = true;
  const dateField = $('#tx-date');
  dateField.removeAttribute('aria-invalid');
  dateField.removeAttribute('aria-describedby');
}
function openTransaction(id = null) {
  $('#transaction-form').reset();
  clearTransactionDateError();
  const t = state.transactions.find(t => t.id === id);
  $('#transaction-id').value = t?.id || '';
  $('#transaction-dialog-title').textContent = t ? 'Редактировать операцию' : 'Новая операция';
  $('#tx-type').value = t?.type || 'expense';
  updateCategoryOptions($('#tx-type').value, t?.category);
  $('#tx-amount').value = t?.amount ?? '';
  $('#tx-description').value = t?.description || '';
  $('#tx-date').value = t?.date || (selectedMonth === localDate().slice(0, 7) ? localDate() : `${selectedMonth}-01`);
  $('#transaction-dialog').showModal();
}
function openGoal() { $('#goal-form').reset(); $('#goal-saved').value = 0; $('#goal-dialog').showModal(); }

$('#month-select').value = selectedMonth;
$('#month-select').addEventListener('change', e => {
  const field = e.target;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(field.value)) {
    field.value = selectedMonth;
    notify('Введите корректный месяц в формате ГГГГ-ММ (месяц от 01 до 12).', true);
    return;
  }
  selectedMonth = field.value;
  render();
});
$('#tx-type').addEventListener('change', e => updateCategoryOptions(e.target.value));
$('#filter-type').addEventListener('change', renderTransactions);
$('#filter-category').addEventListener('change', renderTransactions);
$$('[data-open-transaction]').forEach(b => b.addEventListener('click', () => openTransaction()));
$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
$$('.nav-item').forEach(b => b.addEventListener('click', () => switchPage(b.dataset.page)));
$$('[data-jump]').forEach(b => b.addEventListener('click', () => switchPage(b.dataset.jump)));
$('#add-goal-btn').addEventListener('click', openGoal);
$('#tx-date').addEventListener('input', clearTransactionDateError);
$('#transaction-form').addEventListener('submit', e => {
  e.preventDefault();
  const dateField = $('#tx-date');
  const date = dateField.value;
  if (isValidDate(date) && date > localDate()) {
    $('#tx-date-error').hidden = false;
    dateField.setAttribute('aria-invalid', 'true');
    dateField.setAttribute('aria-describedby', 'tx-date-error');
    dateField.focus();
    return;
  }
  const id = $('#transaction-id').value || uuid();
  const type = $('#tx-type').value;
  const amount = round(Number($('#tx-amount').value));
  const category = $('#tx-category').value;
  const description = $('#tx-description').value.trim();
  const next = { id, type, amount, category, date, description };
  const transactions = state.transactions.filter(t => t.id !== id).concat(next);
  if (commit({ ...state, transactions })) { $('#transaction-dialog').close(); notify('Операция сохранена.'); }
});
$('#goal-form').addEventListener('submit', e => {
  e.preventDefault();
  const goal = { id: uuid(), name: $('#goal-name').value.trim(), target: round(Number($('#goal-target').value)), saved: round(Number($('#goal-saved').value)) };
  if (commit({ ...state, goals: [...state.goals, goal] })) { $('#goal-dialog').close(); notify('Цель создана.'); }
});
$('#contribute-form').addEventListener('submit', e => {
  e.preventDefault();
  const id = $('#contribute-id').value;
  const amount = round(Number($('#contribute-amount').value));
  const goal = state.goals.find(g => g.id === id);
  if (!goal || !numberOK(amount) || round(goal.saved + amount) > goal.target) { notify('Сумма должна быть положительной и не превышать остаток до цели.', true); return; }
  const goals = state.goals.map(g => g.id === id ? { ...g, saved: round(g.saved + amount) } : g);
  if (commit({ ...state, goals })) { $('#contribute-dialog').close(); notify('Накопления обновлены.'); }
});
document.addEventListener('click', e => {
  const edit = e.target.closest('[data-edit-tx]');
  const del = e.target.closest('[data-delete-tx]');
  const save = e.target.closest('[data-save-budget]');
  const goalDel = e.target.closest('[data-delete-goal]');
  const contribute = e.target.closest('[data-contribute]');
  if (edit) openTransaction(edit.dataset.editTx);
  if (del && confirm('Удалить эту операцию?')) {
    if (commit({ ...state, transactions: state.transactions.filter(t => t.id !== del.dataset.deleteTx) })) notify('Операция удалена.');
  }
  if (save) {
    const category = save.dataset.saveBudget;
    const input = $(`#budget-${category}`);
    const raw = input.value.trim();
    const limits = { ...(state.budgets[selectedMonth] || {}) };
    if (raw === '') delete limits[category];
    else { const limit = round(Number(raw)); if (!numberOK(limit, true)) { notify('Введите корректный неотрицательный лимит.', true); return; } limits[category] = limit; }
    const budgets = { ...state.budgets, [selectedMonth]: limits };
    if (commit({ ...state, budgets })) notify('Лимит сохранён.');
  }
  if (goalDel && confirm('Удалить финансовую цель?')) {
    if (commit({ ...state, goals: state.goals.filter(g => g.id !== goalDel.dataset.deleteGoal) })) notify('Цель удалена.');
  }
  if (contribute) { $('#contribute-form').reset(); $('#contribute-id').value = contribute.dataset.contribute; $('#contribute-dialog').showModal(); }
});
$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `moneymap-${localDate()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Резервная копия создана.');
});
$('#import-btn').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 4 * 1024 * 1024) throw new Error('Файл слишком большой (максимум 4 МБ).');
    const next = validateState(JSON.parse(await file.text()));
    if (!confirm('Импорт полностью заменит текущие данные. Продолжить?')) return;
    if (commit(next)) notify('Данные успешно импортированы.');
  } catch (error) { notify(`Ошибка импорта: ${error.message}`, true); }
  finally { e.target.value = ''; }
});
$('#demo-btn').addEventListener('click', () => {
  if (!confirm('Заполнить приложение демонстрационными данными? Текущие записи будут заменены.')) return;
  const today = localDate();
  const date = (day) => `${selectedMonth}-${String(Math.min(day, new Date(Number(selectedMonth.slice(0, 4)), Number(selectedMonth.slice(5, 7)), 0).getDate())).padStart(2, '0')}`;
  const demo = [
    ['income', 42000, 'salary', 'Подработка', 2], ['income', 3500, 'stipend', 'Стипендия', 5],
    ['expense', 2350, 'food', 'Продукты на неделю', 4], ['expense', 410, 'transport', 'Проезд', 6],
    ['expense', 750, 'entertainment', 'Кино', 7], ['expense', 510, 'food', 'Обед в кафе', 9],
    ['expense', 1890, 'home', 'Товары для дома', 11], ['expense', 990, 'health', 'Аптека', 12],
    ['expense', 1200, 'food', 'Супермаркет', 13], ['expense', 320, 'transport', 'Метро', 15],
  ];
  const transactions = demo.map(([type, amount, category, description, day]) => ({ id: uuid(), type, amount, category, description, date: date(day) }));
  const goals = [{ id: uuid(), name: 'Поездка на выходные', target: 20000, saved: 7500 }, { id: uuid(), name: 'Новый ноутбук', target: 80000, saved: 18000 }];
  const budgets = { [selectedMonth]: { food: 8000, transport: 2500, entertainment: 3000, home: 4000 } };
  if (commit({ transactions, goals, budgets })) { switchPage('dashboard'); notify('Демоданные загружены.'); }
});
render();