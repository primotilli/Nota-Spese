const test = require('node:test');
const assert = require('node:assert');
const L = require('../logic.js');

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('parseAmount', () => {
  assert.strictEqual(L.parseAmount('12,50'), 1250);
  assert.strictEqual(L.parseAmount('12.5'), 1250);
  assert.strictEqual(L.parseAmount('1.234,56'), 123456);
  assert.strictEqual(L.parseAmount('€ 7'), 700);
  assert.ok(Number.isNaN(L.parseAmount('abc')));
  assert.ok(Number.isNaN(L.parseAmount('1,234')));
});

test('formatMoney', () => {
  assert.strictEqual(L.formatMoney(123456), '1.234,56 €');
  assert.strictEqual(L.formatMoney(-5), '-0,05 €');
});

test('divisione in parti uguali conserva il totale', () => {
  const e = { amount: 1000, paidBy: { a: 1000 }, split: { mode: 'equal', values: { a: 1, b: 1, c: 1 } } };
  const { owed } = L.computeOwed(e);
  assert.strictEqual(sum(owed), 1000);
  assert.deepStrictEqual(Object.values(owed).sort(), [333, 333, 334]);
});

test('percentuali e quote', () => {
  const p = L.computeOwed({ amount: 10000, split: { mode: 'percent', values: { a: 50, b: 30, c: 20 } } });
  assert.deepStrictEqual(p.owed, { a: 5000, b: 3000, c: 2000 });
  const bad = L.computeOwed({ amount: 10000, split: { mode: 'percent', values: { a: 50, b: 30 } } });
  assert.ok(bad.error);
  const s = L.computeOwed({ amount: 1000, split: { mode: 'shares', values: { a: 2, b: 1 } } });
  assert.strictEqual(sum(s.owed), 1000);
  assert.strictEqual(s.owed.a, 667);
});

test('importi esatti devono sommare al totale', () => {
  assert.ok(L.computeOwed({ amount: 1000, split: { mode: 'exact', values: { a: 400, b: 500 } } }).error);
  assert.deepStrictEqual(
    L.computeOwed({ amount: 1000, split: { mode: 'exact', values: { a: 400, b: 600 } } }).owed,
    { a: 400, b: 600 }
  );
});

test('saldi e semplificazione', () => {
  const people = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const expenses = [
    { amount: 12000, paidBy: { a: 12000 }, split: { mode: 'equal', values: { a: 1, b: 1, c: 1, d: 1 } } },
    { amount: 4000, paidBy: { b: 4000 }, split: { mode: 'equal', values: { a: 1, b: 1, c: 1, d: 1 } } },
    { amount: 3000, paidBy: { c: 1000, d: 2000 }, split: { mode: 'equal', values: { c: 1, d: 1 } } },
  ];
  const { balances } = L.computeBalances(people, expenses, []);
  assert.strictEqual(sum(balances), 0);
  assert.deepStrictEqual(balances, { a: 8000, b: 0, c: -4500, d: -3500 });
  const t = L.simplifyDebts(balances);
  assert.ok(t.length <= 3);
  // applicando i trasferimenti i saldi si azzerano
  const after = L.computeBalances(people, expenses, t).balances;
  Object.values(after).forEach((v) => assert.strictEqual(v, 0));
});

test('rimborso registrato riduce il debito', () => {
  const people = [{ id: 'a' }, { id: 'b' }];
  const ex = [{ amount: 2000, paidBy: { a: 2000 }, split: { mode: 'equal', values: { a: 1, b: 1 } } }];
  const { balances } = L.computeBalances(people, ex, [{ from: 'b', to: 'a', amount: 400 }]);
  assert.deepStrictEqual(balances, { a: 600, b: -600 });
});

test('debiti a coppie coerenti con i saldi', () => {
  const people = ['a', 'b', 'c'].map((id) => ({ id }));
  const ex = [
    { amount: 900, paidBy: { a: 900 }, split: { mode: 'equal', values: { a: 1, b: 1, c: 1 } } },
    { amount: 600, paidBy: { b: 600 }, split: { mode: 'equal', values: { a: 1, b: 1, c: 1 } } },
  ];
  const pw = L.pairwiseDebts(ex, []);
  const net = { a: 0, b: 0, c: 0 };
  pw.forEach((t) => { net[t.from] -= t.amount; net[t.to] += t.amount; });
  assert.deepStrictEqual(net, L.computeBalances(people, ex, []).balances);
});

test('stress: 10 persone, spese casuali, saldi sempre a somma zero', () => {
  const people = Array.from({ length: 10 }, (_, i) => ({ id: 'p' + i }));
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ex = [];
  for (let k = 0; k < 200; k++) {
    const amount = 1 + Math.floor(rnd() * 50000);
    const payer = people[Math.floor(rnd() * 10)].id;
    const values = {};
    people.forEach((p) => { if (rnd() < 0.6) values[p.id] = 1 + Math.floor(rnd() * 3); });
    if (!Object.keys(values).length) values[payer] = 1;
    ex.push({ amount, paidBy: { [payer]: amount }, split: { mode: 'shares', values } });
  }
  const { balances } = L.computeBalances(people, ex, []);
  assert.strictEqual(sum(balances), 0);
  const t = L.simplifyDebts(balances);
  assert.ok(t.length <= 9);
  const after = L.computeBalances(people, ex, t).balances;
  Object.values(after).forEach((v) => assert.strictEqual(v, 0));
});

test('validateExpense restituisce codici di errore traducibili', () => {
  const base = { description: 'Cena', amount: 1000, paidBy: { a: 1000 }, split: { mode: 'equal', values: { a: 1 } } };
  assert.strictEqual(L.validateExpense(base), null);
  assert.deepStrictEqual(L.validateExpense({ ...base, description: ' ' }), { code: 'noDescription' });
  assert.deepStrictEqual(L.validateExpense({ ...base, paidBy: { a: 900 } }), { code: 'paidSum', params: { sum: 900, total: 1000 } });
  assert.strictEqual(L.validateExpense({ ...base, split: { mode: 'percent', values: { a: 90 } } }).code, 'percentSum');
});
