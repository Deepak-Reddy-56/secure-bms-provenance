import { api } from './api';
import type { LocationConfig, OperationalLocation } from '../types/location';

export async function getLocations(
  signal?: AbortSignal
): Promise<OperationalLocation[]> {
  const response = await api.get<{ locations: OperationalLocation[] }>(
    '/api/locations',
    signal
  );

  return response.locations;
}

export async function getAdminLocations(
  signal?: AbortSignal,
  includeArchived = false
): Promise<LocationConfig[]> {
  const response = await api.get<{ locations: LocationConfig[] }>(
    '/api/admin/locations' + (includeArchived ? '?includeArchived=true' : ''),
    signal
  );

  return response.locations;
}

export async function createAdminLocation(
  payload: { name: string; code: string; pincode: string },
  signal?: AbortSignal
): Promise<LocationConfig> {
  const response = await api.post<{ location: LocationConfig }>(
    '/api/admin/locations',
    payload,
    signal
  );

  return response.location;
}

export async function updateAdminLocationStatus(
  id: string,
  active: boolean,
  signal?: AbortSignal
): Promise<LocationConfig> {
  const response = await api.put<{ location: LocationConfig }>(
    '/api/admin/locations/' + encodeURIComponent(id) + '/status',
    { active },
    signal
  );

  return response.location;
}

export async function deleteAdminLocation(id: string): Promise<LocationConfig> {
  const response = await api.delete<{ location: LocationConfig }>('/api/admin/locations/' + encodeURIComponent(id));
  return response.location;
}

export async function restoreAdminLocation(id: string): Promise<LocationConfig> {
  const response = await api.put<{ location: LocationConfig }>('/api/admin/locations/' + encodeURIComponent(id) + '/restore', {});
  return response.location;
}
