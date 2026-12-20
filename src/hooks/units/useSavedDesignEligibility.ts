/**
 * Browser read of one saved design's combat and Solo eligibility.
 *
 * The answer comes from `GET /api/units/custom/:id/eligibility`; nothing is
 * decided here. Each change of design, saved version or retry starts a new
 * uncached request and aborts the previous one, so a late answer for an
 * earlier design or version is never shown.
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 */
import { useCallback, useEffect, useState } from 'react';

import {
  isSavedDesignEligibility,
  type ISavedDesignEligibility,
} from '@/types/unit/SavedDesignEligibility';

export type SavedDesignEligibilityLoad =
  | { readonly kind: 'ready'; readonly eligibility: ISavedDesignEligibility }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'error'; readonly message: string };

export type SavedDesignEligibilityLoader = (
  designId: string,
  signal: AbortSignal,
) => Promise<SavedDesignEligibilityLoad>;

export type SavedDesignEligibilityState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly eligibility: ISavedDesignEligibility;
    }
  | { readonly status: 'not-found' }
  | { readonly status: 'error'; readonly message: string };

function errorMessage(body: unknown, status: number): string {
  if (
    body !== null &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string' &&
    body.error
  )
    return body.error;
  return `The server answered ${status}.`;
}

export async function fetchSavedDesignEligibility(
  designId: string,
  signal?: AbortSignal,
): Promise<SavedDesignEligibilityLoad> {
  const response = await fetch(
    `/api/units/custom/${encodeURIComponent(designId)}/eligibility`,
    { cache: 'no-store', ...(signal ? { signal } : {}) },
  );
  if (response.status === 404) return { kind: 'not-found' };
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok)
    return { kind: 'error', message: errorMessage(body, response.status) };
  return isSavedDesignEligibility(body) && body.designId === designId
    ? { kind: 'ready', eligibility: body }
    : { kind: 'error', message: 'The eligibility answer was malformed.' };
}

/**
 * Eligibility of `designId`, or `idle` when `designId` is null. `version`
 * is part of the request key only, so saving a new version rechecks.
 */
export function useSavedDesignEligibility(
  designId: string | null,
  version?: number,
  load: SavedDesignEligibilityLoader = fetchSavedDesignEligibility,
): { readonly state: SavedDesignEligibilityState; readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SavedDesignEligibilityState>(
    designId ? { status: 'loading' } : { status: 'idle' },
  );
  useEffect(() => {
    if (!designId) {
      setState({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    load(designId, controller.signal)
      .then((result): SavedDesignEligibilityState => {
        switch (result.kind) {
          case 'ready':
            return { status: 'ready', eligibility: result.eligibility };
          case 'not-found':
            return { status: 'not-found' };
          case 'error':
            return { status: 'error', message: result.message };
          default: {
            const exhaustive: never = result;
            return exhaustive;
          }
        }
      })
      .catch(
        (error: unknown): SavedDesignEligibilityState => ({
          status: 'error',
          message:
            error instanceof Error ? error.message : 'The request failed.',
        }),
      )
      .then((next) => {
        if (!controller.signal.aborted) setState(next);
      });
    return () => controller.abort();
  }, [designId, version, attempt, load]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { state, retry };
}
