// Component domain types for the BMS Provenance system
import type { ProvenanceStatus, ProvenanceCondition } from './provenance';

export interface Component {
  componentID: string;
  componentType: string;
  manufacturer: string;
  manufactureDate: string;
  location: string;
  status: ComponentStatus;
  shipmentDestination?: string;
  receivedLocation?: string;
  custodyLocation?: string;
  displayComponentID?: string;
  revisionCount?: number;
  qualityDecision?: { eventType: string; reason: string; revisionNumber: number };
}

/** Full Day 2 lifecycle status union */
export type ComponentStatus =
  | 'MANUFACTURED'
  | 'REVISION_REQUIRED'
  | 'REJECTED'
  | 'CERTIFIED'
  | 'SHIPPED'
  | 'RECEIVED'
  | 'TRANSFERRED'
  | 'ASSEMBLED';

// ── Day 1 payloads ──────────────────────────────────────────

export interface RegisterComponentPayload {
  componentTypeId: string;
  manufacturer: string;
  manufactureDate: string;
  location: string;
}

export interface ComponentVerificationResult {
  verified: boolean;
  verificationStatus: 'COMPONENT VERIFIED' | 'COMPONENT NOT VERIFIED';
  component: Component | null;
  componentID?: string;
  idFormat: {
    valid: boolean;
    status: 'VALID' | 'INVALID_DATE' | 'LEGACY_OR_INVALID';
    message: string;
  };
  typeConfiguration: {
    name: string;
  } | null;
  typeConfigurationStatus:
    | 'REGISTERED'
    | 'UNKNOWN_TYPE_CODE'
    | 'TYPE_NUMBER_MISMATCH'
    | 'NOT_FOUND'
    | 'NOT_CHECKED';
  currentHolder: string | null;
  provenanceAvailable: boolean;
  provenanceEventCount: number;
  provenanceStatus: ProvenanceStatus;
  provenanceCondition: ProvenanceCondition;
}

// ── Day 2 lifecycle action payloads ─────────────────────────

export interface CertifyComponentPayload {
  certificationDate: string;
  complianceReference: string;
}

export interface ShipComponentPayload {
  fromLocationId: string;
  toLocationId: string;
  shipmentDate: string;
}

export interface ReceiveComponentPayload {
  receivedDate: string;
}

export interface TransferCustodyPayload {
  assemblerId: string;
  transferDate: string;
}

export type AssembleComponentPayload = Record<string, never>;

// ── Action result from any lifecycle operation ───────────────

export interface LifecycleActionResult {
  component: Component;
  message?: string;
  /** Business shipment reference returned only after a successful shipment. */
  shipmentID?: string;
  shipmentDate?: string;
}

// ── State machine types ──────────────────────────────────────

export type RegistrationState = 'idle' | 'submitting' | 'success' | 'error';
export type SearchState = 'idle' | 'searching' | 'found' | 'not_found' | 'error';
export type ActionState = 'idle' | 'submitting' | 'success' | 'error';

export type NetworkStatus = 'connected' | 'connecting' | 'disconnected';

export interface FabricHealthResult {
  connected: boolean;
  network?: string;
  chaincode?: string;
  identity?: string;
  error?: string;
  details?: {
    peer?: string;
    mspId?: string;
    orderer?: string;
    channel?: string;
    chaincode?: string;
  };
}

export interface SystemOverview {
  registeredCount: number | null;
  networkStatus: NetworkStatus;
}

