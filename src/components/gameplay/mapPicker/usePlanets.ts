import { useCallback, useMemo, useState } from 'react';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { IClimateFacts } from '@/types/battlefield/SiteOptions';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { useStarMap } from '@/components/campaign/useStarMap';
import { climateFactsOf } from '@/lib/starmap/climateFacts';
import {
  campaignDateFrom,
  DEFAULT_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { readSite } from '@/utils/gameplay/battlefield/siteChoice';

/** The planets a map can be on, and what is known of the chosen one. */
export interface IPlanets {
  /**
   * The star map: not asked for yet, on its way, not to be had, or here. Only
   * then can another planet be chosen.
   */
  readonly state: 'closed' | 'loading' | 'failed' | 'ready';
  /** Asks for the star map: the planet field was opened. */
  readonly open: () => void;
  readonly retry: () => void;
  /** The systems of the chosen day, or of the one a planet is first shown on. */
  readonly systems: readonly IStarSystem[];
  readonly selected?: IStarSystem;
  /** Of the chosen planet; absent without one and while they are not known. */
  readonly facts?: IClimateFacts;
  /** Of any planet. Needs the star map. */
  readonly factsOf: (place: IMapPlace) => IClimateFacts;
  /** The chosen planet, if `recipe` is one of its sites. */
  readonly placeOf: (recipe: IBattlefieldRecipe) => IMapPlace | undefined;
}

const NONE: readonly IStarSystem[] = [];
const factsOf = ({ system, date }: IMapPlace): IClimateFacts =>
  climateFactsOf(system, campaignDateFrom(date));

/**
 * The star map is large, so it is fetched only when the planet field is opened
 * or a planet is chosen already.
 */
export function usePlanets(place: IMapPlace | undefined): IPlanets {
  const [opened, setOpened] = useState(false);
  const isNeeded = opened || !!place;
  const { map, retry } = useStarMap(isNeeded);
  const open = useCallback(() => setOpened(true), []);
  const ready = typeof map === 'object';
  const system = place?.system;
  const date = place?.date;
  const facts = useMemo(
    () => (ready && system && date ? factsOf({ system, date }) : undefined),
    [ready, system, date],
  );
  const { systems, selected } = useMemo(() => {
    if (!ready || !isNeeded) return { systems: NONE, selected: undefined };
    const day = campaignDateFrom(date ?? DEFAULT_CAMPAIGN_START);
    return {
      systems: map.systemsOn(day),
      selected: system ? map.findSystem(system, day) : undefined,
    };
  }, [ready, isNeeded, map, system, date]);
  return {
    state: !isNeeded ? 'closed' : ready ? 'ready' : map,
    open,
    retry,
    systems,
    selected,
    facts,
    factsOf,
    placeOf: (recipe) =>
      place && facts && readSite({ recipe }, facts).levels ? place : undefined,
  };
}
