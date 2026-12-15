import type { ProvenanceStatus } from '../../types/provenance';

const STATUS_TONE: Record<ProvenanceStatus, string> = {
  'PROVENANCE VALID': 'valid',
  'PROVENANCE INCOMPLETE': 'incomplete',
  'PROVENANCE INVALID': 'invalid',
  'PROVENANCE UNAVAILABLE': 'unavailable',
};

export function ProvenanceStatusBadge({ status }: { status: ProvenanceStatus }) {
  return <span className={`provenance-status-badge ${STATUS_TONE[status]}`}>{status}</span>;
}
