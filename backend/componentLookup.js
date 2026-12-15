'use strict';
const { validateComponentIdFormat } = require('./componentId');

// Display IDs are read-only aliases; only the current ledger-backed alias is accepted.
function canonicalLookupID(value) {
  const match = value.match(/^(.*?)(-RE[0-9]{2,}(?:-R)?|-R)$/);
  return match && validateComponentIdFormat(match[1]).valid ? match[1] : value;
}

async function resolveComponentLookup(value, identity, getComponentFromLedger) {
  const requested = value.trim().toUpperCase();
  const id = canonicalLookupID(requested);
  const component = await getComponentFromLedger(id, identity);
  if (requested !== id && component.displayComponentID !== requested) {
    throw new Error('Component not found.');
  }
  return { id, component };
}

module.exports = { canonicalLookupID, resolveComponentLookup };
