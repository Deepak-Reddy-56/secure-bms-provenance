export interface LocationConfig {
  id: string;
  name: string;
  code: string;
  pincode: string;
  active: boolean;
  archivedAt?: string;
  createdAt: string;
}

export interface OperationalLocation {
  id: string;
  name: string;
}
