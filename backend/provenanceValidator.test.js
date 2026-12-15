'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateProvenance } = require('./provenanceValidator');

function event(eventType, overrides = {}) {
  const base = {
    eventType,
    timestamp: '2026-09-30T10:00:00.000Z',
    actor: 'actor1',
    location: 'Bengaluru',
  };

  const dataByType = {
    MANUFACTURED: { manufacturer: 'EVTech Manufacturing' },
    CERTIFIED: { certificateID: 'CERT-BMS-2026-001', complianceReference: 'ISO-9001' },
    SHIPPED: { from: 'Bengaluru', to: 'Mysuru', shipmentID: 'SHIP-TEST-001', shipmentDate: '2026-09-30' },
    RECEIVED: { actor: 'warehouse1', location: 'Mysuru', receivedDate: '2026-09-30' },
    TRANSFERRED: { actor: 'warehouse1', location: 'Mysuru', from: 'warehouse1', to: 'assembler1', transferDate: '2026-09-30' },
    ASSEMBLED: { actor: 'assembler1', location: 'Mysuru', assemblyID: 'ASSY-001' },
  };

  return { ...base, ...(dataByType[eventType] || {}), ...overrides };
}

const validHistory = [
  event('MANUFACTURED'),
  event('CERTIFIED'),
  event('SHIPPED'),
  event('RECEIVED'),
  event('TRANSFERRED'),
  event('ASSEMBLED'),
];

test('accepts a complete ordered provenance history', () => {
  const result = validateProvenance(validHistory);
  assert.equal(result.valid, true);
  assert.equal(result.status, 'PROVENANCE VALID');
  assert.equal(result.condition, 'VALID');
  assert.equal(result.warning, null);
  assert.equal(result.completedStages, 6);
});

test('every correctly recorded nonterminal stage is incomplete, not invalid', () => {
  for (let count = 1; count < validHistory.length; count++) {
    const result = validateProvenance(validHistory.slice(0, count));
    assert.equal(result.valid, false);
    assert.equal(result.status, 'PROVENANCE INCOMPLETE');
    assert.equal(result.condition, 'INCOMPLETE');
    assert.equal(result.checks.sequenceValid, true);
    assert.equal(result.checks.requiredEventsPresent, false);
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.pendingStages, validHistory.slice(count).map(item => item.eventType));
  }
});

test('missing history is unavailable rather than a valid or incomplete lifecycle', () => {
  const result = validateProvenance([]);
  assert.equal(result.status, 'PROVENANCE UNAVAILABLE');
  assert.equal(result.valid, false);
  assert.equal(result.checks.sequenceValid, false);
});

test('skipped earlier stages are invalid even when future stages remain', () => {
  const result = validateProvenance([event('MANUFACTURED'), event('SHIPPED')]);
  assert.equal(result.status, 'PROVENANCE INVALID');
  assert.equal(result.condition, 'INCONSISTENT');
  assert.equal(result.checks.sequenceValid, false);
});

test('nonchronological partial history is invalid', () => {
  const result = validateProvenance([
    event('MANUFACTURED'),
    event('CERTIFIED', { timestamp: '2026-09-29T10:00:00.000Z' }),
  ]);
  assert.equal(result.status, 'PROVENANCE INVALID');
  assert.equal(result.checks.timestampsValid, false);
});

test('rejects an out-of-order provenance history', () => {
  const result = validateProvenance([
    event('MANUFACTURED'),
    event('SHIPPED'),
    event('CERTIFIED'),
    event('RECEIVED'),
    event('TRANSFERRED'),
    event('ASSEMBLED'),
  ]);
  assert.equal(result.valid, false);
  assert.equal(result.checks.sequenceValid, false);
});

test('rejects missing actor, timestamp and location data', () => {
  const result = validateProvenance([
    event('MANUFACTURED', { actor: '', timestamp: '', location: '' }),
    event('CERTIFIED'),
    event('SHIPPED'),
    event('RECEIVED'),
    event('TRANSFERRED'),
    event('ASSEMBLED'),
  ]);
  assert.equal(result.valid, false);
  assert.equal(result.checks.actorDataComplete, false);
  assert.equal(result.checks.timestampsValid, false);
  assert.equal(result.checks.locationsComplete, false);
});


test('classifies missing lifecycle data as incomplete provenance', () => {
  const result = validateProvenance(validHistory.slice(0, 3));
  assert.equal(result.condition, 'INCOMPLETE');
  assert.equal(result.status, 'PROVENANCE INCOMPLETE');
  assert.equal(result.warning?.title, 'Lifecycle in progress');
  assert.match(result.message, /Awaiting warehouse receipt/);
});

test('classifies an unexpected event order as provenance inconsistency', () => {
  const result = validateProvenance([
    event('MANUFACTURED'),
    event('CERTIFIED'),
    event('RECEIVED'),
    event('SHIPPED'),
    event('TRANSFERRED'),
    event('ASSEMBLED'),
  ]);
  assert.equal(result.condition, 'INCONSISTENT');
  assert.equal(result.warning?.title, 'Provenance inconsistency detected');
});

test('classifies missing required fields of a recorded event as invalid provenance', () => {
  const result = validateProvenance(
    validHistory.map((item, index) =>
      index === 1 ? event('CERTIFIED', { complianceReference: '' }) : item
    )
  );
  assert.equal(result.status, 'PROVENANCE INVALID');
  assert.equal(result.condition, 'INCONSISTENT');
  assert.equal(result.warning?.title, 'Provenance inconsistency detected');
});

function quality(type, revisionNumber, overrides = {}) {
  return event(type, { revisionNumber, reason: 'Inspection remarks', ...overrides });
}

test('accepts multiple completed revision cycles before certification', () => {
  const result = validateProvenance([
    validHistory[0],
    quality('REVISION_REQUESTED', 1), quality('REVISION_RESUBMITTED', 1),
    quality('REVISION_REQUESTED', 2), quality('REVISION_RESUBMITTED', 2),
    ...validHistory.slice(1),
  ]);
  assert.equal(result.valid, true);
  assert.equal(result.completedStages, 6);
});

test('accepts terminal rejection with or without prior revisions', () => {
  assert.equal(validateProvenance([validHistory[0], quality('REJECTED', 0)]).valid, true);
  assert.equal(validateProvenance([
    validHistory[0], quality('REVISION_REQUESTED', 1),
    quality('REVISION_RESUBMITTED', 1), quality('REJECTED', 1),
  ]).valid, true);
});

test('rejects certification without resubmission and progression after rejection', () => {
  for (const decision of [quality('REVISION_REQUESTED', 1), quality('REJECTED', 0)]) {
    const result = validateProvenance([validHistory[0], decision, ...validHistory.slice(1)]);
    assert.equal(result.valid, false);
    assert.equal(result.checks.sequenceValid, false);
  }
});

test('rejects incorrect revision numbers and resubmission by another manufacturer', () => {
  for (const resubmission of [
    quality('REVISION_RESUBMITTED', 2),
    quality('REVISION_RESUBMITTED', 1, { actor: 'another-manufacturer' }),
  ]) {
    assert.equal(validateProvenance([
      validHistory[0], quality('REVISION_REQUESTED', 1), resubmission,
      ...validHistory.slice(1),
    ]).valid, false);
  }
});

test('requires quality decision remarks', () => {
  assert.equal(validateProvenance([
    validHistory[0], quality('REJECTED', 0, { reason: '' }),
  ]).valid, false);
});

test('pending revision remains incomplete rather than approved', () => {
  const result = validateProvenance([validHistory[0], quality('REVISION_REQUESTED', 1)]);
  assert.equal(result.valid, false);
  assert.equal(result.condition, 'INCOMPLETE');
  assert.equal(result.status, 'PROVENANCE INCOMPLETE');
  assert.equal(result.checks.sequenceValid, true);
  assert.deepEqual(result.issues, []);
});

test('resubmitted component remains incomplete while awaiting certification', () => {
  const result = validateProvenance([
    validHistory[0], quality('REVISION_REQUESTED', 1),
    quality('REVISION_RESUBMITTED', 1),
  ]);
  assert.equal(result.status, 'PROVENANCE INCOMPLETE');
  assert.equal(result.checks.sequenceValid, true);
  assert.equal(result.pendingStages[0], 'CERTIFIED');
});

test('terminal rejection is valid provenance, not approval to continue', () => {
  const result = validateProvenance([validHistory[0], quality('REJECTED', 0)]);
  assert.equal(result.status, 'PROVENANCE VALID');
  assert.equal(result.checks.requiredEventsPresent, true);
  assert.deepEqual(result.pendingStages, []);
  assert.match(result.message, /rejection is correctly recorded/);
});

test('mismatched delivery location is invalid even before assembly', () => {
  const result = validateProvenance([...validHistory.slice(0, 3), event('RECEIVED', { location: 'Bengaluru' })]);
  assert.equal(result.status, 'PROVENANCE INVALID');
  assert.match(result.issues[0], /shipment destination/);
});

test('mismatched assembly location or receiving custodian is invalid', () => {
  const moved = validateProvenance([...validHistory.slice(0, 5), event('ASSEMBLED', { location: 'Bengaluru' })]);
  assert.equal(moved.status, 'PROVENANCE INVALID');
  assert.match(moved.issues[0], /custody transfer/);
  const wrongActor = validateProvenance([...validHistory.slice(0, 4), event('TRANSFERRED', { from: 'another-warehouse' })]);
  assert.equal(wrongActor.status, 'PROVENANCE INVALID');
  const wrongAssembler = validateProvenance([...validHistory.slice(0, 5), event('ASSEMBLED', { actor: 'assembler2' })]);
  assert.equal(wrongAssembler.status, 'PROVENANCE INVALID');
});
