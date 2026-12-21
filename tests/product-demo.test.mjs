import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCalendarDate, localDate, monthlyTotals, parseDemoAmount, validDemoDates, validDemoWallet,
} from '../src/shared/demoData.js';

test('Wallet supports its grouped example and small amounts without rounding to whole units', () => {
  for (const input of ['1 500,50', '1\u00a0500.50', '1\u202f500,5', '1500.50']) {
    assert.equal(parseDemoAmount(input), 1500.5);
  }
  assert.equal(parseDemoAmount('0,01'), 0.01);
  for (const input of ['20 1', '0x10', '1e3', '1.234', '1,2.3', '0', '-1', '', '9999999999999999']) {
    assert.equal(parseDemoAmount(input), null);
  }
});

test('Wallet keeps previous months in history while the overview includes only the selected month', () => {
  const expenses = [
    { date: '2026-12-29', amount: 0.1, category: 'cafe' },
    { date: '2026-12-31', amount: 0.2, category: 'cafe' },
    { date: '2026-11-30', amount: 234, category: 'other' },
    { date: '2026-12-01', amount: 12, category: 'other' },
    { date: '2025-12-01', amount: 99, category: 'other' },
  ];
  assert.deepEqual(monthlyTotals(expenses, '2026-12'), {
    total: 12.3, grouped: [{ key: 'other', value: 12 }, { key: 'cafe', value: 0.3 }],
  });
  assert.deepEqual(monthlyTotals(expenses, '2027-01'), { total: 0, grouped: [] });
  assert.equal(expenses.length, 5);
  assert.equal(localDate(1, undefined, new Date(2026, 11, 31, 23)), '2027-01-01');
});

test('outdated local demo formats and impossible dates are handled before rendering', () => {
  const dates = { contacts: [{ name: 'Тест', id: 'one', relation: '', birthday: '2000-02-29' }], advance: true, sameDay: true };
  assert.ok(validDemoDates(dates));
  assert.equal(validDemoDates({ ...dates, contacts: [] }), true);
  assert.equal(validDemoDates({ ...dates, contacts: [null] }), false);
  assert.equal(validDemoDates({}), false);
  for (const invalid of ['1999-02-29', '2020-06-31', '0000-02-20', '20.12.1999', null]) {
    assert.equal(isCalendarDate(invalid), false);
  }
  const expense = { id: 'one', date: '2026-12-20', amount: 12.5, category: 'home' };
  const wallet = { currency: '₽', budget: 1200, expenses: [expense] };
  const categories = { home: {} };
  assert.ok(validDemoWallet(wallet, categories));
  assert.equal(validDemoWallet(null, categories), false);
  assert.equal(validDemoWallet({ ...wallet, expenses: [null] }, categories), false);
  assert.equal(validDemoWallet({ ...wallet, expenses: [{ ...expense, category: 'unknown' }] }, categories), false);
});
