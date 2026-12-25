import type { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import type { EventStoreService } from '@/lib/events/EventStoreService';
import type * as aerospaceRegistry from '@/stores/aerospaceStoreRegistry';
import type * as unitRegistry from '@/stores/unitStoreRegistry';
import type * as vehicleRegistry from '@/stores/vehicleStoreRegistry';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UNIT_TEMPLATES } from '@/unit-editor/unitTemplates';

declare global {
  interface Window {
    __ZUSTAND_STORES__?: {
      campaign: ReturnType<typeof useCampaignStore>;
      campaignPersistence: typeof useCampaignPersistenceStore;
      campaignRoster: typeof useCampaignRosterStore;
      force: typeof useForceStore;
      pilot: typeof usePilotStore;
      encounter: typeof useEncounterStore;
      gameplay: typeof useGameplayStore;
      quickGame: typeof useQuickGameStore;
      tabManager: typeof useTabManagerStore;
    };
    __AEROSPACE_REGISTRY__?: typeof aerospaceRegistry;
    __VEHICLE_REGISTRY__?: typeof vehicleRegistry;
    __UNIT_REGISTRY__?: typeof unitRegistry;
    __UNIT_TEMPLATES__?: typeof UNIT_TEMPLATES;
    __EVENT_STORE__?: EventStoreService;
    __E2E_MODE__?: boolean;
    /** Live co-op campaign transport lookup (performance pack, 23.1). */
    __CAMPAIGN_SYNC_TRANSPORT__?: typeof getActiveCampaignSyncTransport;
    /** Per-context observation the controlled loopback runner reads back. */
    __PERFORMANCE_OBSERVER_STATE__?: {
      frames: {
        sequence: number;
        serverTs: string;
        renderedAtMs: number;
      }[];
      state: {
        highestSequence: number;
        appliedSequence: number;
        recoveredRevision: number;
        peakPendingEnvelopes: number;
        peakPendingBytes: number;
        maxFrameEvents: number;
        maxFrameBytes: number;
        pendingEnvelopes: number;
        pendingBytes: number;
      };
      /** Error frames this context's transport received, by intent id. */
      refusals: { code: string; reason: string; intentId: string }[];
    };
    /** This context's post-warm-up JS heap reading, in bytes. */
    __PERFORMANCE_HEAP_BASELINE__?: number;
    /**
     * Per-viewer TACTICAL observation (E2E-74, umbrella 22.3). Separate
     * from `__PERFORMANCE_OBSERVER_STATE__` because that one watches the
     * campaign sync transport; this one wraps `WebSocket` to watch the
     * match socket, and a pack could legitimately arm both.
     */
    __TACTICAL_OBSERVER_STATE__?: {
      frames: {
        deliverySequence: number;
        serverTs: string;
        renderedAtMs: number;
      }[];
      peakPendingEnvelopes: number;
      peakPendingBytes: number;
      pendingEnvelopes: number;
      pendingBytes: number;
    };
    /** Counts one frame until it is painted; see helpers/pendingFrames.ts. */
    __E2E_COUNT_PENDING_FRAME__?: (
      depth: {
        pendingEnvelopes: number;
        pendingBytes: number;
        peakPendingEnvelopes: number;
        peakPendingBytes: number;
      },
      bytes: number,
      painted: () => void,
    ) => void;
    /** This context's post-warm-up JS heap reading for the tactical pack. */
    __TACTICAL_HEAP_BASELINE__?: number;
  }
}

export {};
