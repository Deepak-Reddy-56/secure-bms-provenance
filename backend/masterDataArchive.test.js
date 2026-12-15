'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function fakeCollection(record) {
  const matches = filter => Object.entries(filter).every(([key, value]) =>
    value && typeof value === 'object' && '$exists' in value
      ? (key in record) === value.$exists : record[key] === value);
  return {
    find: filter => ({ sort: () => ({ toArray: async () => matches(filter) ? [record] : [] }) }),
    findOne: async filter => matches(filter) ? record : null,
    updateOne: async (filter, update) => {
      if (!matches(filter)) return { matchedCount: 0 };
      Object.assign(record, update.$set || {});
      for (const key of Object.keys(update.$unset || {})) delete record[key];
      return { matchedCount: 1 };
    },
  };
}
const collections = {
  componentTypes: fakeCollection({ id: 'type', code: 'BATT', active: true }),
  locations: fakeCollection({ id: 'loc', code: 'HOS', active: true }),
};
require('./db/mongo').getDb = async () => ({ collection: name => collections[name] });
const types = require('./componentTypeStore');
const locations = require('./locationStore');

for (const [name, id, list, archive, restore, status, lookup] of [
  ['component type', 'type', types.listComponentTypes, types.archiveComponentType,
    types.restoreComponentType, types.setComponentTypeStatus, types.getComponentType],
  ['location', 'loc', locations.listLocations, locations.archiveLocation,
    locations.restoreLocation, locations.setLocationStatus, locations.getLocation],
]) {
  test(name + ' archive preserves record and requires explicit reactivation', async () => {
    assert.equal((await list()).length, 1);
    const deleted = await archive(id);
    assert.equal(deleted.active, false);
    assert.ok(deleted.archivedAt);
    assert.equal((await list()).length, 0);
    assert.equal((await list({ includeInactive: true })).length, 0);
    assert.equal((await list({ includeInactive: true, includeArchived: true })).length, 1);
    assert.equal((await lookup(id)).code, deleted.code);
    await assert.rejects(status(id, true), /not found/i);
    await assert.rejects(archive(id), /not found/i);
    const restored = await restore(id);
    assert.equal(restored.archivedAt, undefined);
    assert.equal(restored.active, false);
    await status(id, true);
    assert.equal((await list()).length, 1);
  });
}
