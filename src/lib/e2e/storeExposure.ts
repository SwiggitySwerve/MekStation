/**
 * E2E Store Exposure
 *
 * Exposes Zustand stores globally for E2E test injection.
 * Only active when NEXT_PUBLIC_E2E_MODE=true
 */

import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import { getEventStore } from '@/lib/events/EventStoreService';
import * as aerospaceRegistry from '@/stores/aerospaceStoreRegistry';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import * as unitRegistry from '@/stores/unitStoreRegistry';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import {
  useTabManagerStore,
  UNIT_TEMPLATES,
} from '@/stores/useTabManagerStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import * as vehicleRegistry from '@/stores/vehicleStoreRegistry';
import { logger } from '@/utils/logger';

export function exposeStoresForE2E(): void {
  if (typeof window === 'undefined') return;
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return;

  window.__E2E_MODE__ = true;
  window.__ZUSTAND_STORES__ = {
    // Call the lazy wrapper so the StoreApi (with `.getState`/`.setState`/
    // `.subscribe`) is exposed directly — see the Window-interface comment
    // above. PT-004 fix. `useCampaignStore` follows Zustand's `use*` naming
    // convention but is a plain function (not a React hook) — it's safe to
    // call outside a component body.
    // oxlint-disable-next-line react-hooks/rules-of-hooks
    campaign: useCampaignStore(),
    campaignPersistence: useCampaignPersistenceStore,
    campaignRoster: useCampaignRosterStore,
    force: useForceStore,
    pilot: usePilotStore,
    encounter: useEncounterStore,
    gameplay: useGameplayStore,
    quickGame: useQuickGameStore,
    tabManager: useTabManagerStore,
  };
  window.__AEROSPACE_REGISTRY__ = aerospaceRegistry;
  window.__VEHICLE_REGISTRY__ = vehicleRegistry;
  window.__UNIT_REGISTRY__ = unitRegistry;
  window.__UNIT_TEMPLATES__ = UNIT_TEMPLATES;
  window.__EVENT_STORE__ = getEventStore();
  // The live co-op campaign socket, for the controlled loopback
  // performance runner (umbrella 23.1). The runner has to issue commands
  // on the SAME authenticated transport the surface uses - a second
  // socket for the GM would look like a host reconnect and pause the
  // session - and it has to observe delivered frames on each guest's own
  // transport to time an accepted command to its eligible render. Both
  // need the module-scope registry, which is otherwise unreachable from
  // a page script. Read-only accessor, behind the same E2E-mode guard as
  // every other exposure here.
  window.__CAMPAIGN_SYNC_TRANSPORT__ = getActiveCampaignSyncTransport;

  // Browser tests press every phase button themselves, unless one has already
  // chosen this setting on its page.
  if (!localStorage.getItem('tactical-settings:v1'))
    useTacticalSettingsStore.getState().setAutomaticSteps(false);

  logger.debug('[E2E] Stores exposed for testing');
}

export function isE2EMode(): boolean {
  return typeof window !== 'undefined' && window.__E2E_MODE__ === true;
}
