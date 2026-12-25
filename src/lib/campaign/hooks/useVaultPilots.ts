import { useEffect, useMemo } from 'react';

import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';

/** The vault's pilots by id, asked for once `needed` and the campaign has people. */
export function useVaultPilots(needed = true): ReadonlyMap<string, IPilot> {
  const people = useCampaignRosterStore((state) => state.pilots.length);
  const pilots = usePilotStore((state) => state.pilots);
  useEffect(() => {
    const vault = usePilotStore.getState();
    // Several parts of a page ask; only the first request goes out.
    if (needed && people > 0 && !vault.vaultLoaded && !vault.isLoading)
      void vault.loadPilots();
  }, [needed, people]);
  return useMemo(() => buildPilotLookup(pilots), [pilots]);
}
