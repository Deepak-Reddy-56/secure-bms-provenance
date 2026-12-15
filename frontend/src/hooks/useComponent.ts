import { useState, useRef, useCallback, useEffect } from 'react';
import {
  registerComponent,
  verifyComponent,
  getSystemOverview,
} from '../services/componentService';
import type {
  Component,
  ComponentVerificationResult,
  RegisterComponentPayload,
} from '../types/component';
import type { RegistrationState, SearchState, NetworkStatus } from '../types/component';
import { ApiError } from '../types/api';

// ─── Registration Hook ───────────────────────────────────────────────────────

interface UseRegistrationReturn {
  state: RegistrationState;
  registeredComponent: Component | null;
  errorMessage: string | null;
  isDuplicate: boolean;
  register: (payload: RegisterComponentPayload) => Promise<void>;
  reset: () => void;
}

export function useRegistration(): UseRegistrationReturn {
  const [state, setState] = useState<RegistrationState>('idle');
  const [registeredComponent, setRegisteredComponent] = useState<Component | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDuplicate, setIsDuplicate] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const register = useCallback(async (payload: RegisterComponentPayload) => {
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = new AbortController();

    setState('submitting');
    setErrorMessage(null);
    setIsDuplicate(false);
    setRegisteredComponent(null);

    try {
      const component = await registerComponent(payload, abortRef.current.signal);
      setRegisteredComponent(component);
      setState('success');
    } catch (err) {
      if (err instanceof ApiError) {
        setIsDuplicate(err.isConflict);
        setErrorMessage(err.message);
      } else if (err instanceof Error && err.name === 'AbortError') {
        // Request was cancelled — stay in current state
        return;
      } else {
        setErrorMessage('An unexpected error occurred. Please try again.');
      }
      setState('error');
    }
  }, []);

  const reset = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    setState('idle');
    setRegisteredComponent(null);
    setErrorMessage(null);
    setIsDuplicate(false);
  }, []);

  return { state, registeredComponent, errorMessage, isDuplicate, register, reset };
}

// ─── Component Search Hook ───────────────────────────────────────────────────

interface UseComponentSearchReturn {
  state: SearchState;
  component: Component | null;
  verification: ComponentVerificationResult | null;
  errorMessage: string | null;
  search: (componentID: string) => Promise<void>;
  clear: () => void;
}

export function useComponentSearch(): UseComponentSearchReturn {
  const [state, setState] = useState<SearchState>('idle');
  const [component, setComponent] = useState<Component | null>(null);
  const [verification, setVerification] = useState<ComponentVerificationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const search = useCallback(async (componentID: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setState('searching');
    setErrorMessage(null);
    setComponent(null);
    setVerification(null);

    try {
      const result = await verifyComponent(componentID, controller.signal);
      if (controller.signal.aborted || abortRef.current !== controller) return;
      setVerification(result);

      if (result.verified && result.component) {
        setComponent(result.component);
        setState('found');
      } else {
        setState('not_found');
        setErrorMessage(
          result.idFormat.valid
            ? 'The component ID is not registered on the Fabric ledger.'
            : result.idFormat.message
        );
      }
    } catch (err) {
      if (controller.signal.aborted || abortRef.current !== controller) return;
      if (err instanceof ApiError) {
        if (err.isNotFound) {
          setState('not_found');
        } else {
          setErrorMessage(err.message);
          setState('error');
        }
      } else if (err instanceof Error && err.name === 'AbortError') {
        return;
      } else {
        setErrorMessage('An unexpected error occurred. Please try again.');
        setState('error');
      }
    }
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState('idle');
    setComponent(null);
    setVerification(null);
    setErrorMessage(null);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { state, component, verification, errorMessage, search, clear };
}

import { checkFabricHealth } from '../services/componentService';
import type { FabricHealthResult } from '../types/component';

interface UseNetworkStatusReturn {
  status: NetworkStatus;
  health: FabricHealthResult | null;
  refresh: () => Promise<void>;
}

export function useNetworkStatus(enabled = true): UseNetworkStatusReturn {
  const [status, setStatus] = useState<NetworkStatus>('connecting');
  const [health, setHealth] = useState<FabricHealthResult | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) {
      return;
    }

    const res = await checkFabricHealth();
    setHealth(res);
    setStatus(res.connected ? 'connected' : 'disconnected');
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setHealth(null);
      setStatus('connecting');
      return;
    }

    void refresh();
    const interval = setInterval(() => void refresh(), 10000);
    return () => clearInterval(interval);
  }, [enabled, refresh]);

  return { status, health, refresh };
}


// ─── System Overview Hook ────────────────────────────────────────────────────

interface UseSystemOverviewReturn {
  registeredCount: number | null;
  loading: boolean;
  refresh: () => void;
}

export function useSystemOverview(): UseSystemOverviewReturn {
  const [registeredCount, setRegisteredCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);

    const overview = await getSystemOverview();

    setRegisteredCount(overview?.registeredCount ?? null);
    setLoading(false);
  }, []);

  return { registeredCount, loading, refresh };
}
