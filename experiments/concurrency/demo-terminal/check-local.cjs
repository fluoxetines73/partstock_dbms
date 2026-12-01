'use strict';
const assert = require('node:assert/strict');
const { parse, summarize, expectedSale, schemaPattern } = require('./shared.cjs');

// Contract checks only. They cannot establish MySQL locks, snapshots or successful transactions.
assert.deepEqual(expectedSale(1, 1), { quantity: 0, confirmed: 1, movements: 1 });
assert.deepEqual(expectedSale(2, 1), { quantity: 0, confirmed: 2, movements: 2 });
assert.deepEqual(expectedSale(3, 2), { quantity: 1, confirmed: 1, movements: 1 });
assert.equal(parse([]).mode, 'all');
assert.equal(parse(['snapshot', '--auto']).auto, true);
assert.equal(parse(['last-unit', '--stock', '3', '--quantity', '2']).quantity, 2);
for (const args of [ ['bad'], ['last-unit', '--stock', '1;drop'], ['last-unit', '--stock', '0'],
  ['last-unit', '--stock', '1', '--quantity', '2'], ['snapshot', '--stock', '2'],
  ['all', '--quantity', '2'], ['last-unit', '--label', '   '], ['snapshot', '--unknown'] ]) {
  assert.throws(() => parse(args));
}
assert(schemaPattern.test('partstock_e_term_0123456789abcdef'));
assert(!schemaPattern.test('partstock_lab'));
const good = {
  meta: [{ initial_qty: '3' }], inventory: [{ quantity: '1' }],
  orders: [{ order_id: 'A', quantity: '2', status: 'CONFIRMED' },
    { order_id: 'B', quantity: '2', status: 'DRAFT' }],
  movements: [{ order_id: 'A', quantity_delta: '-2' }],
};
assert.deepEqual(summarize(good), { quantity: 1, ledger: 1, movementCount: 1,
  confirmed: 1, draft: 1, nonnegative: true, reconciles: true, sourcesAgree: true });
const lostUpdate = structuredClone(good);
lostUpdate.orders[1].status = 'CONFIRMED';
lostUpdate.movements.push({ order_id: 'B', quantity_delta: '-2' });
assert.equal(summarize(lostUpdate).reconciles, false);
const wrongSource = structuredClone(good);
wrongSource.movements[0].order_id = 'B';
assert.equal(summarize(wrongSource).sourcesAgree, false);
const duplicated = structuredClone(good);
duplicated.movements.push({ ...duplicated.movements[0] });
assert.equal(summarize(duplicated).sourcesAgree, false);
const wrongDelta = structuredClone(good);
wrongDelta.movements[0].quantity_delta = -1;
assert.equal(summarize(wrongDelta).sourcesAgree, false);
const negative = structuredClone(good);
negative.inventory[0].quantity = -1;
assert.equal(summarize(negative).nonnegative, false);
console.log('PASS local contracts (arguments, numeric normalization, ledger/source checks).');
console.log('Database execution is NOT verified by this local check.');
