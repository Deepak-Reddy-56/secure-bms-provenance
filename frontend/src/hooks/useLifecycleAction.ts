import { useState, useRef, useCallback, useEffect } from 'react';
import { ApiError } from '../types/api';
import type { ActionState, LifecycleActionResult } from '../types/component';
import type { ProvenanceEvent } from '../types/provenance';
import { getComponentHistory } from '../services/componentService';

// ── Generic lifecycle action hook ─────────────────────────────

interface UseLifecycleActionReturn {
  state: ActionState;
  result: LifecycleActionResult | null;
  errorMessage: string | null;
  isUnauthorized: boolean;
  isInvalidState: boolean;
  execute: (fn: (signal: AbortSignal) => Promise<LifecycleActionResult>) => Promise<boolean>;
  reset: () => void;
}

export function useLifecycleAction(): UseLifecycleActionReturn {
  const [state,          setState]          = useState<ActionState>('idle');
  const [result,         setResult]         = useState<LifecycleActionResult | null>(null);
  const [errorMessage,   setErrorMessage]   = useState<string | null>(null);
  const [isUnauthorized, setIsUnauthorized] = useState(false);
  const [isInvalidState, setIsInvalidState] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const execute = useCallback(async (
    fn: (signal: AbortSignal) => Promise<LifecycleActionResult>
  ) => {
    if (abortRef.current) abortRef.current.abort();
    abortRef.current = new AbortController();

    setState('submitting');
    setResult(null);
    setErrorMessage(null);
    setIsUnauthorized(false);
    setIsInvalidState(false);

    try {
      const res = await fn(abortRef.current.signal);
      setResult(res);
      setState('success');
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        const isAuth   = err.statusCode === 401 || err.statusCode === 403;
        const isState  = err.statusCode === 409;
        setIsUnauthorized(isAuth);
        setIsInvalidState(isState);
        setErrorMessage(humanizeError(err));
      } else if (err instanceof Error && err.name === 'AbortError') {
        return false;
      } else {
        setErrorMessage('An unexpected error occurred. Please try again.');
      }
      setState('error');
      return false;
    }
  }, []);

  const reset = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    setState('idle');
    setResult(null);
    setErrorMessage(null);
    setIsUnauthorized(false);
    setIsInvalidState(false);
  }, []);

  return { state, result, errorMessage, isUnauthorized, isInvalidState, execute, reset };
}

// ── Provenance history hook ────────────────────────────────────

interface UseProvenanceHistoryReturn {
  events: ProvenanceEvent[];
  loading: boolean;
  errorMessage: string | null;
  fetch: (componentID: string) => Promise<void>;
  clear: () => void;
}

export function useProvenanceHistory(routeBase = '/api/components'): UseProvenanceHistoryReturn {
  const [events,       setEvents]       = useState<ProvenanceEvent[]>([]);
  const [loading,      setLoading]      = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetch = useCallback(async (componentID: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMessage(null);
    setEvents([]);

    try {
      const history = await getComponentHistory(
        componentID,
        controller.signal,
        routeBase
      );
      if (controller.signal.aborted || abortRef.current !== controller) return;
      setEvents(history);
      setErrorMessage(null);
    } catch (err) {
      if (controller.signal.aborted || abortRef.current !== controller) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      if (err instanceof ApiError) {
        setErrorMessage(humanizeError(err));
      } else {
        setErrorMessage('Failed to retrieve provenance history.');
      }
    } finally {
      if (abortRef.current === controller && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [routeBase]);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setEvents([]);
    setErrorMessage(null);
    setLoading(false);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), [routeBase]);

  return { events, loading, errorMessage, fetch, clear };
}

// ── Error humaniser ───────────────────────────────────────────

function humanizeError(err: ApiError): string {
  const { statusCode, message } = err;

  // Fabric Gateway wraps chaincode errors inside endorsement errors.
  const fabricMessage =
    message?.match(/message:"([^"]+)"/)?.[1];

  const cleanMessage = (fabricMessage || message || '').replace(
    /^Error:\s*/,
    ''
  );

  // Specific lifecycle messages
  if (cleanMessage.includes('already assembled at ')) {
    return cleanMessage;
  }

  if (
    cleanMessage === 'Component already assembled.' ||
    cleanMessage.includes(
      'Component cannot be assembled. Current status: ASSEMBLED'
    )
  ) {
    return 'Component already assembled.';
  }

  if (
    cleanMessage.includes(
      'Component cannot be received. Current status: ASSEMBLED'
    )
  ) {
    return 'Component already received and assembled.';
  }

  if (
    cleanMessage === 'Component already certified.' ||
    cleanMessage.includes('Component already certified')
  ) {
    return 'Component already certified.';
  }

  if (
    cleanMessage.includes(
      'Component cannot be received. Current status: RECEIVED'
    )
  ) {
    return 'Component already received.';
  }

  if (cleanMessage.includes('Custody has already been transferred to ')) {
    return cleanMessage;
  }

  if (
    cleanMessage.includes(
      'Component cannot be transferred. Current status: TRANSFERRED'
    )
  ) {
    return 'Custody has already been transferred.';
  }

  if (
    cleanMessage.includes(
      'Component cannot be transferred. Current status: ASSEMBLED'
    )
  ) {
    return 'Component already transferred and assembled.';
  }

  if (
    cleanMessage.includes(
      'Component cannot be shipped. Current status: SHIPPED'
    )
  ) {
    return 'Component already shipped.';
  }

  if (/Expected \d+ parameters, but \d+ have been supplied/i.test(cleanMessage)) {
    return 'Fabric chaincode is out of sync with the backend. Restart the backend and redeploy the current chaincode.';
  }

  if (cleanMessage.includes('No active assembler is configured')) {
    return 'No active assembler is configured. Ask the administrator to configure the assembler.';
  }

  if (cleanMessage.includes('Only the assembler recorded in the custody transfer')) {
    return 'This component is assigned to a different assembler.';
  }

  if (cleanMessage.includes('Unauthorized role')) {
    return 'Unauthorized role.';
  }

  if (cleanMessage.includes('Component already exists')) {
    return 'Component already exists.';
  }

  if (cleanMessage.includes('Component not found')) {
    return 'Component not found.';
  }

  if (
    cleanMessage &&
    cleanMessage !== `Request failed with status ${statusCode}`
  ) {
    return cleanMessage;
  }

  switch (statusCode) {
    case 0:
      return 'Unable to reach the provenance service. Check your connection.';
    case 400:
      return 'Validation error — please check your inputs.';
    case 401:
      return 'Authentication required. You are not logged in.';
    case 403:
      return 'You are not authorized to perform this operation.';
    case 404:
      return 'Component not found.';
    case 409:
      return 'This lifecycle operation is not valid for the component\'s current state.';
    case 500:
      return 'An internal server error occurred. Please try again later.';
    default:
      return `Request failed (status ${statusCode}).`;
  }
}
