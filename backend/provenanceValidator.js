'use strict';

const EXPECTED_SEQUENCE = [
  'MANUFACTURED',
  'CERTIFIED',
  'SHIPPED',
  'RECEIVED',
  'TRANSFERRED',
  'ASSEMBLED',
];

function hasValue(value) {
  return value !== undefined && value !== null &&
    String(value).trim() !== '' &&
    String(value).trim() !== 'Unknown' &&
    String(value).trim() !== 'unknown';
}

function validTimestamp(value) {
  if (!hasValue(value)) return false;
  return !Number.isNaN(new Date(value).getTime());
}

function validateProvenance(history) {
  const events = Array.isArray(history) ? history : [];
  const actualSequence = events.map(event => event?.eventType || 'UNKNOWN');
  const issues = [];
  let requiredDataComplete = true;

  if (events.length === 0) {
    issues.push('No provenance events were returned from the ledger.');
  }

  // Quality cycles may repeat only between manufacture and certification.
  let stageIndex = 0;
  let revisionCount = 0;
  let awaitingResubmission = false;
  let rejected = false;
  let sequenceValid = events.length > 0;
  const originalManufacturer = events[0]?.actor;
  for (const event of events) {
    const type = event?.eventType;
    if (rejected) { sequenceValid = false; break; }
    if (stageIndex === 1 && !awaitingResubmission && type === 'REVISION_REQUESTED') {
      revisionCount++;
      awaitingResubmission = true;
      if (event.revisionNumber !== revisionCount) sequenceValid = false;
    } else if (stageIndex === 1 && awaitingResubmission && type === 'REVISION_RESUBMITTED') {
      awaitingResubmission = false;
      if (event.revisionNumber !== revisionCount || event.actor !== originalManufacturer) sequenceValid = false;
    } else if (stageIndex === 1 && !awaitingResubmission && type === 'REJECTED') {
      rejected = true;
      if (event.revisionNumber !== revisionCount) sequenceValid = false;
    } else if (!awaitingResubmission && stageIndex < EXPECTED_SEQUENCE.length && type === EXPECTED_SEQUENCE[stageIndex]) {
      stageIndex++;
    } else {
      sequenceValid = false;
      break;
    }
  }
  // A correct prefix is still progressing, not a failed consistency check.
  // A permanent rejection is a legitimate terminal outcome.
  const requiredEventsPresent = sequenceValid &&
    (rejected || stageIndex === EXPECTED_SEQUENCE.length);
  if (!sequenceValid && events.length > 0) {
    issues.push('Lifecycle sequence mismatch: invalid stage or quality decision.');
  }
  const pendingStages = sequenceValid && !rejected
    ? EXPECTED_SEQUENCE.slice(stageIndex)
    : [];

  let chronological = true;
  for (let index = 1; index < events.length; index += 1) {
    const previous = new Date(events[index - 1]?.timestamp).getTime();
    const current = new Date(events[index]?.timestamp).getTime();
    if (Number.isFinite(previous) && Number.isFinite(current) && current < previous) {
      chronological = false;
      issues.push(
        'Event timestamps are not chronological between events ' +
        index + ' and ' + (index + 1) + '.'
      );
    }
  }

  events.forEach((event, index) => {
    const eventNumber = index + 1;
    const eventName = event?.eventType || 'UNKNOWN';

    if (!hasValue(event?.actor)) {
      requiredDataComplete = false;
      issues.push('Event ' + eventNumber + ' (' + eventName + ') is missing its actor.');
    }
    if (!validTimestamp(event?.timestamp)) {
      requiredDataComplete = false;
      issues.push('Event ' + eventNumber + ' (' + eventName + ') has a missing or invalid timestamp.');
    }
    switch (eventName) {
      case 'REVISION_REQUESTED':
      case 'REVISION_RESUBMITTED':
      case 'REJECTED':
        if (!hasValue(event?.reason) || !hasValue(event?.location) || !Number.isSafeInteger(event?.revisionNumber) || event.revisionNumber < 0) {
          requiredDataComplete = false;
          issues.push('Quality event is missing required decision information.');
        }
        break;
      case 'MANUFACTURED':
        if (!hasValue(event?.location)) {
          requiredDataComplete = false;
          issues.push('Event ' + eventNumber + ' (MANUFACTURED) is missing its location.');
        }
        if (!hasValue(event?.manufacturer)) {
          requiredDataComplete = false;
          issues.push('Manufactured event is missing the manufacturer.');
        }
        break;
      case 'CERTIFIED':
        if (!hasValue(event?.location)) {
          requiredDataComplete = false;
          issues.push('Event ' + eventNumber + ' (CERTIFIED) is missing its location.');
        }
        if (!hasValue(event?.certificateID)) {
          requiredDataComplete = false;
          issues.push('Certified event is missing the certificate reference.');
        }
        if (!hasValue(event?.complianceReference)) {
          requiredDataComplete = false;
          issues.push('Certified event is missing the compliance reference.');
        }
        break;
      case 'SHIPPED':
        // A shipment is location-bearing through its origin and destination.
        if (!hasValue(event?.from) || !hasValue(event?.to)) {
          requiredDataComplete = false;
          issues.push('Shipped event is missing the origin or destination.');
        }
        if (!hasValue(event?.shipmentID)) {
          requiredDataComplete = false;
          issues.push('Shipped event is missing the shipment reference.');
        }
        if (!validTimestamp(event?.shipmentDate)) {
          requiredDataComplete = false;
          issues.push('Shipped event has a missing or invalid shipment date.');
        }
        break;
      case 'RECEIVED':
        if (!hasValue(event?.location)) {
          requiredDataComplete = false;
          issues.push('Event ' + eventNumber + ' (RECEIVED) is missing its location.');
        }
        if (!validTimestamp(event?.receivedDate)) {
          requiredDataComplete = false;
          issues.push('Received event has a missing or invalid receipt date.');
        }
        break;
      case 'TRANSFERRED':
        if (!hasValue(event?.location)) {
          requiredDataComplete = false;
          issues.push('Event ' + eventNumber + ' (TRANSFERRED) is missing its location.');
        }
        if (!hasValue(event?.from) || !hasValue(event?.to)) {
          requiredDataComplete = false;
          issues.push('Transferred event is missing the custody origin or destination.');
        }
        if (!validTimestamp(event?.transferDate)) {
          requiredDataComplete = false;
          issues.push('Transferred event has a missing or invalid transfer date.');
        }
        break;
      case 'ASSEMBLED':
        if (!hasValue(event?.location)) {
          requiredDataComplete = false;
          issues.push('Event ' + eventNumber + ' (ASSEMBLED) is missing its location.');
        }
        if (!hasValue(event?.assemblyID)) {
          requiredDataComplete = false;
          issues.push('Assembled event is missing the assembly reference.');
        }
        break;
      default:
        issues.push('Unknown provenance event type: ' + eventName + '.');
        break;
    }
  });

  // Compare handoffs already recorded. Future handoffs are not errors, but
  // conflicting locations or custodians in recorded events are inconsistencies.
  const shipment = events.find(event => event?.eventType === 'SHIPPED');
  const receipt = events.find(event => event?.eventType === 'RECEIVED');
  const transfer = events.find(event => event?.eventType === 'TRANSFERRED');
  const assembly = events.find(event => event?.eventType === 'ASSEMBLED');

  if (hasValue(shipment?.to) && hasValue(receipt?.location) &&
      shipment.to !== receipt.location) {
    issues.push('Warehouse receipt location does not match the shipment destination.');
  }
  if (hasValue(receipt?.actor) && hasValue(transfer?.from) &&
      receipt.actor !== transfer.from) {
    issues.push('Custody transfer was not recorded by the receiving warehouse.');
  }
  if (hasValue(transfer?.to) && hasValue(assembly?.actor) &&
      transfer.to !== assembly.actor) {
    issues.push('Assembly was not performed by the assigned assembler.');
  }
  if (hasValue(transfer?.location) && hasValue(assembly?.location) &&
      transfer.location !== assembly.location) {
    issues.push('Assembly location does not match the recorded custody transfer.');
  }

  const uniqueIssues = [...new Set(issues)];
  const actorDataComplete =
    events.length > 0 && events.every(event => hasValue(event?.actor));
  const timestampsValid =
    events.length > 0 && chronological && events.every(event => validTimestamp(event?.timestamp));
  const locationsComplete =
    events.length > 0 && events.every(event => {
      switch (event?.eventType) {
        case 'SHIPPED':
          return hasValue(event?.from) && hasValue(event?.to);
        case 'REVISION_REQUESTED':
        case 'REVISION_RESUBMITTED':
        case 'REJECTED':
        case 'MANUFACTURED':
        case 'CERTIFIED':
        case 'RECEIVED':
        case 'TRANSFERRED':
        case 'ASSEMBLED':
          return hasValue(event?.location);
        default:
          return false;
      }
    });

  const condition = events.length === 0
    ? 'UNAVAILABLE'
    : uniqueIssues.length > 0
      ? 'INCONSISTENT'
      : requiredEventsPresent
        ? 'VALID'
        : 'INCOMPLETE';

  const valid = condition === 'VALID';
  const statusByCondition = {
    VALID: 'PROVENANCE VALID',
    INCOMPLETE: 'PROVENANCE INCOMPLETE',
    INCONSISTENT: 'PROVENANCE INVALID',
    UNAVAILABLE: 'PROVENANCE UNAVAILABLE',
  };
  const stageLabels = {
    MANUFACTURED: 'manufacture',
    CERTIFIED: 'certification',
    SHIPPED: 'shipment',
    RECEIVED: 'warehouse receipt',
    TRANSFERRED: 'custody transfer',
    ASSEMBLED: 'assembly',
  };
  const messages = {
    VALID: rejected
      ? 'The rejection is correctly recorded. No further lifecycle stages are required.'
      : 'All required lifecycle events are present and in the expected sequence.',
    INCOMPLETE: awaitingResubmission
      ? 'Recorded events are consistent. Awaiting manufacturer resubmission.'
      : 'Recorded events are consistent. Awaiting ' + (stageLabels[pendingStages[0]] || 'the next lifecycle stage') + '.',
    INCONSISTENT: requiredDataComplete
      ? 'Recorded lifecycle events failed consistency checks.'
      : 'Recorded lifecycle events contain missing or invalid required information.',
    UNAVAILABLE: 'No provenance events were returned from the ledger.',
  };
  const warning = condition === 'INCONSISTENT'
    ? { title: 'Provenance inconsistency detected', message: messages[condition] }
    : condition === 'INCOMPLETE'
      ? { title: 'Lifecycle in progress', message: messages[condition] }
      : null;

  return {
    valid,
    status: statusByCondition[condition],
    message: messages[condition],
    condition,
    warning,
    pendingStages,
    expectedSequence: [...EXPECTED_SEQUENCE],
    actualSequence,
    completedStages: EXPECTED_SEQUENCE.filter(stage => actualSequence.includes(stage)).length,
    issues: uniqueIssues,
    checks: {
      sequenceValid,
      requiredEventsPresent,
      actorDataComplete,
      timestampsValid,
      locationsComplete,
    },
  };
}

module.exports = {
  EXPECTED_SEQUENCE,
  validateProvenance,
};
