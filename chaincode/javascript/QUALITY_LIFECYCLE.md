# Pre-certification quality lifecycle

Scope: certification only. Existing certification and downstream operations are unchanged. Warehouse and assembly location changes are out of scope.

| Transaction | Role | From | To |
| --- | --- | --- | --- |
| RequestRevision(componentID, reason) | certifier | MANUFACTURED | REVISION_REQUIRED |
| ResubmitComponent(componentID, correctiveAction) | original manufacturer | REVISION_REQUIRED | MANUFACTURED |
| RejectComponent(componentID, reason) | certifier | MANUFACTURED | REJECTED |

Reasons and corrective actions must contain 1–1000 characters after trimming. The signed Fabric enrollment identity supplies the actor. Revision count increments on request, not resubmission. The canonical key never changes. Display IDs append -RE01, -RE02, etc., and -R on rejection. Existing records without revision metadata default to zero revisions. The latest qualityDecision is retained in current state; each decision remains available in the Fabric key history with transaction ID and ledger timestamp. Rejected records cannot progress through existing state guards.

## Verification

From chaincode/javascript, with existing dependencies installed:

```sh
node --test lib/qualityLifecycle.test.js
```

These tests use a mock Fabric context and do not replace live endorsement, authorization or concurrency tests. Backend APIs, display-ID lookup, history mapping, provenance validation and UI integration are subsequent phases. Do not deploy or upgrade the chaincode until integration is complete and tested. Never reset the network to upgrade this feature.
