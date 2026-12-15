'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveComponentLookup } = require('./componentLookup');
const id = 'BMS-MOTH-01151226001';
const identity = 'test-reader';
function ledger(suffix) {
  return async (key, actor) => {
    assert.equal(key, id);
    assert.equal(actor, identity);
    return { componentID: id, displayComponentID: id + suffix };
  };
}
test('canonical lookup works after revision', async () => {
  assert.equal((await resolveComponentLookup(id, identity, ledger('-RE02'))).id, id);
});
test('current revision and rejection aliases resolve to canonical key', async () => {
  for (const suffix of ['-RE01', '-R', '-RE02-R']) {
    assert.equal((await resolveComponentLookup(id + suffix, identity, ledger(suffix))).id, id);
  }
});
test('fabricated and superseded aliases fail closed', async () => {
  for (const suffix of ['-RE99', '-RE01', '-R', '-RE02']) {
    await assert.rejects(resolveComponentLookup(id + suffix, identity, ledger('-RE02-R')), /not found/);
  }
});
test('ledger errors propagate instead of accepting an alias', async () => {
  await assert.rejects(resolveComponentLookup(id + '-RE01', identity, async () => { throw new Error('ledger unavailable'); }), /ledger unavailable/);
});
