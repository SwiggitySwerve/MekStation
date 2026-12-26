import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import type { IStarMap } from '@/lib/starmap/starMap';
import type { ICampaign } from '@/types/campaign/Campaign';

import { useStarMap } from '@/components/campaign/useStarMap';
import { loadCompanyBattleValues } from '@/lib/campaign/contracts/companyScale';
import {
  daysAwaitPilotVault,
  loadPilotVaultForDays,
} from '@/lib/campaign/processors/pilotVaultReadiness';
import { outcomesAwaitingSalvage } from '@/lib/campaign/processors/salvageProcessor';
import { loadWreckDesigns } from '@/lib/campaign/salvage/wreckDesigns';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotSelector, usePilotStore } from '@/stores/usePilotStore';

/** What a preview still waits for, and whether reading it failed. */
export interface ITimeJumpWait {
  readonly what: 'star map' | 'pilots' | 'salvage' | 'values';
  readonly failed: boolean;
}

/**
 * Loads what the days of a time jump read besides the campaign: the star map,
 * the pilots' records, the Battle Values and the designs of the wrecks whose salvage is still to
 * be worked out. Playing the days loads them first too, so a preview made
 * without them would show other days. `wait` is null once all are there;
 * `retry` reads again what failed.
 */
export function useTimeJumpReads(campaign: ICampaign): {
  readonly starMap: IStarMap | null;
  readonly wait: ITimeJumpWait | null;
  readonly retry: () => void;
} {
  const { map, retry: retryStarMap } = useStarMap();

  // Read so that a change of either renders; the rule itself has one owner.
  useCampaignRosterStore((state) => state.pilots.length);
  usePilotSelector((state) => state.vaultLoaded);
  const pilotsFailed = usePilotSelector(
    (state) => !state.isLoading && state.error !== null,
  );
  const awaitsPilots = daysAwaitPilotVault(campaign, campaignDayStores);
  useEffect(() => {
    // The campaign can change while the pilots load; one request is enough.
    if (awaitsPilots && !usePilotStore.getState().isLoading)
      void loadPilotVaultForDays(campaign, campaignDayStores);
  }, [awaitsPilots, campaign]);

  const queued = useStore(
    getCampaignStore(),
    (state) => state.pendingBattleOutcomes,
  );
  const battles = useMemo(
    () => outcomesAwaitingSalvage(campaign, queued),
    [campaign, queued],
  );
  const [read, setRead] = useState<typeof battles | null>(null);
  useEffect(() => {
    let isCurrent = true;
    const done = (): void => {
      if (isCurrent) setRead(battles);
    };
    const load = loadWreckDesigns(battles);
    if (load) void load.then(done);
    else done();
    return () => {
      isCurrent = false;
    };
  }, [battles]);

  // New contract offers pay journeys by the units' Battle Values.
  const units = useCampaignRosterStore((state) => state.units);
  const values = useMemo(
    () => loadCompanyBattleValues(campaign, units),
    [campaign, units],
  );
  const [valued, setValued] = useState<typeof values>(null);
  useEffect(() => {
    let isCurrent = true;
    void values?.then(() => isCurrent && setValued(values));
    return () => {
      isCurrent = false;
    };
  }, [values]);

  const retry = useCallback(() => {
    if (map === 'failed') retryStarMap();
    void loadPilotVaultForDays(campaign, campaignDayStores);
  }, [map, retryStarMap, campaign]);

  const starMap = typeof map === 'object' ? map : null;
  let wait: ITimeJumpWait | null = null;
  if (!starMap) wait = { what: 'star map', failed: map === 'failed' };
  else if (awaitsPilots) wait = { what: 'pilots', failed: pilotsFailed };
  else if (battles.length > 0 && read !== battles)
    wait = { what: 'salvage', failed: false };
  else if (values && valued !== values)
    wait = { what: 'values', failed: false };
  return { starMap, wait, retry };
}
