/**
 * The battle of the launch page on the ground its host chose. Only a host
 * chooses one. A guest gives the climate their host told, and gets that battle;
 * without one the battle stays the one offered.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ISiteOption } from '@/types/battlefield/SiteOptions';
import type { SiteClimate } from '@/types/battlefield/SiteProfile';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { useStarMap } from '@/components/campaign/useStarMap';
import {
  battleOnGround,
  climatesOf,
  type MissionGround,
} from '@/lib/campaign/scenario/battleOnGround';

import { GIVE_UP_MS } from './useMissionMap';

const NO_STAR_MAP = 'The star map could not be loaded.';

export interface ILaunchGround {
  /** The battle the page shows and the launch fights. */
  readonly battle: IContractBattle | undefined;
  /** What a host's launch gets; null where the choice is none or cannot be. */
  readonly ground: MissionGround | null;
  /** The star map is being read for a climate chosen before. */
  readonly pending: boolean;
  /** Why the climate chosen cannot be. */
  readonly refused?: string;
  /** What the new degrees did to the weather. */
  readonly weather?: string;
  /** The climate of the offer. */
  readonly offeredClimate?: SiteClimate;
  /** Empty where the climate cannot be chosen. */
  readonly climates: readonly ISiteOption<SiteClimate>[];
  /** Reads the star map again; absent unless that failed. */
  readonly retry?: () => void;
  /** Changes when the star map is here. */
  readonly map: ReturnType<typeof useStarMap>['map'];
}

export function useLaunchGround(
  offered: IContractBattle | undefined,
  systemId: string | undefined,
  chosen: MissionGround | null,
  hosting: boolean,
): ILaunchGround {
  const { map, retry: readAgain } = useStarMap(!!systemId);
  const here = typeof map === 'object';
  const climate =
    offered?.site && systemId && chosen && 'climate' in chosen
      ? chosen
      : undefined;
  const on = useMemo(
    () =>
      climate && offered && systemId && here
        ? battleOnGround(offered, systemId, climate)
        : undefined,
    [climate, offered, systemId, here],
  );
  const climates = useMemo(
    () =>
      hosting && offered?.site && systemId && here
        ? climatesOf(offered, systemId)
        : [],
    [hosting, offered, systemId, here],
  );
  const waiting = !!climate && map === 'loading';
  /** The wait that was given up, by its number. */
  const [givenUp, setGivenUp] = useState<number>();
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setGivenUp(wait), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [waiting, wait]);
  const retry = useCallback(() => {
    setWait((count) => count + 1);
    readAgain();
  }, [readAgain]);
  const failed = map === 'failed' || (waiting && givenUp === wait);
  const kept = chosen && 'climate' in chosen ? null : chosen;
  return {
    battle: on?.battle ?? offered,
    ground: !hosting ? null : on && !on.refused ? climate! : kept,
    pending: waiting && !failed,
    refused: climate && failed ? NO_STAR_MAP : on?.refused,
    weather: on?.weather,
    offeredClimate: offered?.site?.profile.climate,
    climates,
    retry: hosting && offered?.site && failed ? retry : undefined,
    map,
  };
}
