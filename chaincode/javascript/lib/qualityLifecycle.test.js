'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const BMSContract = require('./bmsContract');

const id = 'BMS-MOTH-01151226001';
function fixture(seed = {}) {
    const contract = new BMSContract();
    let state = { componentID: id, status: 'MANUFACTURED', manufacturerActor: 'manufacturer1', ...seed };
    let writes = 0;
    function context(role, actor = role + '1') {
        return {
            clientIdentity: { getAttributeValue: key => key === 'role' ? role : actor },
            stub: {
                getState: async key => key === id ? Buffer.from(JSON.stringify(state)) : Buffer.alloc(0),
                putState: async (key, value) => {
                    assert.equal(key, id);
                    state = JSON.parse(value.toString());
                    writes++;
                },
                getTxID: () => 'tx-' + (writes + 1)
            }
        };
    }
    return { contract, context, state: () => state, writes: () => writes };
}

test('repeated revisions preserve canonical ID and allow certification after resubmission', async () => {
    const f = fixture();
    const c = f.context('certifier');
    const m = f.context('manufacturer');
    for (let n = 1; n <= 2; n++) {
        await f.contract.RequestRevision(c, id, 'Correct tolerance');
        assert.equal(f.state().status, 'REVISION_REQUIRED');
        assert.equal(f.state().displayComponentID, id + '-RE0' + n);
        assert.equal(f.state().qualityDecision.eventType, 'REVISION_REQUESTED');
        await assert.rejects(f.contract.CertifyComponent(c, id, 'CERT-' + id, '2026-12-15', 'test'), /Invalid component status/);
        await f.contract.ResubmitComponent(m, id, 'Tolerance corrected');
        assert.equal(f.state().qualityDecision.eventType, 'REVISION_RESUBMITTED');
        assert.equal(f.state().revisionCount, n);
    }
    await f.contract.CertifyComponent(c, id, 'CERT-' + id, '2026-12-15', 'test');
    assert.equal(f.state().status, 'CERTIFIED');
    assert.equal(f.state().displayComponentID, id + '-RE02');
});

test('rejection is terminal and preserves revision suffix', async () => {
    const f = fixture();
    const c = f.context('certifier');
    const m = f.context('manufacturer');
    await f.contract.RequestRevision(c, id, 'Correct tolerance');
    await f.contract.ResubmitComponent(m, id, 'Corrected');
    await f.contract.RejectComponent(c, id, 'Failed inspection');
    assert.equal(f.state().displayComponentID, id + '-RE01-R');
    assert.equal(f.state().status, 'REJECTED');
    await assert.rejects(f.contract.ResubmitComponent(m, id, 'Retry'), /Invalid component status/);
    await assert.rejects(f.contract.RequestRevision(c, id, 'Retry'), /Invalid component status/);
    await assert.rejects(f.contract.CertifyComponent(c, id, 'CERT-' + id, '2026-12-15', 'test'), /Invalid component status/);
    assert.equal(f.writes(), 3);
});

test('unauthorized actors and invalid remarks cannot mutate state', async () => {
    const f = fixture();
    const c = f.context('certifier');
    await assert.rejects(f.contract.RejectComponent(f.context('auditor'), id, 'Reject'), /Unauthorized/);
    await assert.rejects(f.contract.RequestRevision(f.context('manufacturer'), id, 'Revise'), /Unauthorized/);
    await assert.rejects(f.contract.RequestRevision(c, id, '  '), /remarks/);
    await assert.rejects(f.contract.RejectComponent(c, id, 'x'.repeat(1001)), /remarks/);
    assert.equal(f.writes(), 0);
    await f.contract.RequestRevision(c, id, 'Revise');
    await assert.rejects(f.contract.ResubmitComponent(f.context('manufacturer', 'manufacturer2'), id, 'Corrected'), /original manufacturer/);
    assert.equal(f.writes(), 1);
});

test('unrevised rejection uses only R suffix', async () => {
    const f = fixture();
    await f.contract.RejectComponent(f.context('certifier'), id, 'Failed inspection');
    assert.equal(f.state().displayComponentID, id + '-R');
    assert.equal(f.state().revisionCount, 0);
});

test('warehouse receipt must use shipment destination, with location metadata inherited', async () => {
    const f = fixture({ status: 'SHIPPED', to: 'Mysuru', toCode: 'MYS', toPincode: '570001' });
    const w = f.context('warehouse');
    await assert.rejects(f.contract.ReceiveComponent(w, id, 'Bengaluru', '2026-12-15'), /shipment destination/);
    assert.equal(f.writes(), 0);
    await f.contract.ReceiveComponent(w, id, 'Mysuru', '2026-12-15');
    assert.equal(f.state().receivedLocation, 'Mysuru');
    assert.equal(f.state().receivedLocationCode, 'MYS');
    assert.equal(f.state().receivedLocationPincode, '570001');
});

test('custody transfer is tied to the actual receiving warehouse and receipt location', async () => {
    const f = fixture({ status: 'RECEIVED', warehouse: 'warehouse1', to: 'Mysuru', receivedLocation: 'Mysuru' });
    const w = f.context('warehouse');
    await assert.rejects(f.contract.TransferCustody(f.context('warehouse', 'warehouse2'), id, 'assembler1', 'Mysuru', '2026-12-15'), /warehouse recorded/);
    await assert.rejects(f.contract.TransferCustody(w, id, 'assembler1', 'Bengaluru', '2026-12-15'), /shipment destination/);
    assert.equal(f.writes(), 0);
    await f.contract.TransferCustody(w, id, 'assembler1', 'Mysuru', '2026-12-15');
    assert.equal(f.state().custodyTo, 'assembler1');
    assert.equal(f.state().custodyLocation, 'Mysuru');
});

test('only assigned assembler may assemble at the recorded custody location', async () => {
    const f = fixture({ status: 'TRANSFERRED', custodyTo: 'assembler1', custodyLocation: 'Mysuru' });
    const a = f.context('assembler');
    const assemblyID = id.replace('BMS-', 'ASSY-');
    await assert.rejects(f.contract.AssembleComponent(f.context('assembler', 'assembler2'), id, assemblyID, 'Mysuru'), /assembler recorded/);
    await assert.rejects(f.contract.AssembleComponent(a, id, assemblyID, 'Bengaluru'), /custody transfer/);
    assert.equal(f.writes(), 0);
    await f.contract.AssembleComponent(a, id, assemblyID, 'Mysuru');
    assert.equal(f.state().status, 'ASSEMBLED');
    assert.equal(f.state().assemblyLocation, 'Mysuru');
});

test('missing shipment or custody location cannot be replaced with typed data', async () => {
    const f = fixture({ status: 'SHIPPED' });
    await assert.rejects(f.contract.ReceiveComponent(f.context('warehouse'), id, 'Mysuru', '2026-12-15'), /shipment destination/);
    const g = fixture({ status: 'TRANSFERRED', custodyTo: 'assembler1' });
    await assert.rejects(g.contract.AssembleComponent(g.context('assembler'), id, id.replace('BMS-', 'ASSY-'), 'Mysuru'), /custody transfer/);
    assert.equal(f.writes() + g.writes(), 0);
});
