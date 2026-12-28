import type { Page } from '@playwright/test';

interface ExposedGameplayState {
  readonly isLoading?: boolean;
  readonly error?: string | null;
  readonly session?: {
    readonly id?: string;
    readonly events?: readonly { readonly type?: string }[];
    readonly currentState?: {
      readonly status?: string;
      readonly units?: Record<string, unknown>;
    };
  };
  readonly interactiveSession?: {
    readonly getMovementCapability: (unitId: string) => unknown;
  } | null;
}

interface ExposedZustandStores {
  readonly gameplay?: { readonly getState: () => ExposedGameplayState };
}

/**
 * Snapshot of the mirrored-roster recovery invariants, read from the
 * exposed gameplay store INSIDE the browser realm so
 * `interactiveSession.getMovementCapability(...)` — a real class method,
 * not a structured-clonable value — can be invoked before the result is
 * serialized back to Node for `expect()`.
 */
interface RecoverySnapshot {
  readonly isLoading: boolean | undefined;
  readonly error: string | null | undefined;
  readonly sessionId: string | undefined;
  readonly status: string | undefined;
  readonly hasInteractiveSession: boolean;
  readonly deployedCapabilityPresent: Record<string, boolean>;
  readonly bareCanonicalRefCapabilityPresent: boolean;
  readonly unitCount: number;
  readonly eventTypes: readonly string[];
}

export async function readRecoverySnapshot(
  page: Page,
  deployedIds: readonly string[],
  bareCanonicalRef: string,
): Promise<RecoverySnapshot> {
  return page.evaluate(
    ({ ids, bareRef }) => {
      const stores = (
        window as unknown as { __ZUSTAND_STORES__?: ExposedZustandStores }
      ).__ZUSTAND_STORES__;
      const state = stores?.gameplay?.getState();
      const interactiveSession = state?.interactiveSession;

      const deployedCapabilityPresent: Record<string, boolean> = {};
      for (const id of ids) {
        deployedCapabilityPresent[id] =
          !!interactiveSession &&
          interactiveSession.getMovementCapability(id) !== null;
      }

      return {
        isLoading: state?.isLoading,
        error: state?.error,
        sessionId: state?.session?.id,
        status: state?.session?.currentState?.status,
        hasInteractiveSession:
          interactiveSession !== null && interactiveSession !== undefined,
        deployedCapabilityPresent,
        bareCanonicalRefCapabilityPresent:
          !!interactiveSession &&
          interactiveSession.getMovementCapability(bareRef) !== null,
        unitCount: Object.keys(state?.session?.currentState?.units ?? {})
          .length,
        eventTypes: (state?.session?.events ?? []).map(
          (event) => event.type ?? '',
        ),
      };
    },
    { ids: deployedIds, bareRef: bareCanonicalRef },
  );
}
