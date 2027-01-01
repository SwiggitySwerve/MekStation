/**
 * The map of a solo battle that was opened before. Its launch opens the stored
 * encounter again while the same units and pilots go, so that map is the one to show.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IStoredMissionMap } from '@/lib/campaign/encounter/reusableEncounter';

import { storedMissionMap } from '@/lib/campaign/encounter/reusableEncounter';
import { logger } from '@/utils/logger';

import { soloForceUnits, type ISoloForce } from './missionLaunchPage.solo';
import { GIVE_UP_MS } from './useMissionMap';

export interface IStoredMap {
  /** It is not known yet whether the launch opens a stored map. */
  readonly reading: boolean;
  /** Undefined where the launch makes a new map. */
  readonly stored?: IStoredMissionMap;
  /** It could not be read, so nobody knows which map the launch opens. */
  readonly failed: boolean;
  readonly retry: () => void;
}

/**
 * `given`: a battle with its units; undefined where nothing is stored for it.
 * While `held` the last answer stays.
 */
export function useStoredMissionMap(
  given: ISoloForce | undefined,
  held: boolean,
): IStoredMap {
  const asked = useRef(given);
  if (!held) asked.current = given;
  const force = asked.current;
  const [read, setRead] = useState<{
    readonly key: string;
    readonly stored?: IStoredMissionMap;
    readonly failed: boolean;
  }>();
  const [attempt, setAttempt] = useState(0);
  // An equal battle with equal units asks nothing again.
  const key =
    force?.battle.encounterId &&
    JSON.stringify([
      attempt,
      force.campaign.id,
      force.missionKey,
      force.battle,
      force.rosterUnits.map(({ unitId, unitRef, sourceVersion, pilotId }) => [
        unitId,
        unitRef,
        sourceVersion,
        pilotId,
      ]),
    ]);

  useEffect(() => {
    const now = asked.current;
    if (!key || !now) return undefined;
    let open = true;
    const answer = (stored: IStoredMissionMap | undefined, failed: boolean) => {
      if (!open) return;
      open = false;
      setRead({ key, stored, failed });
    };
    const giveUp = setTimeout(() => answer(undefined, true), GIVE_UP_MS);
    soloForceUnits(now)
      .then((units) =>
        storedMissionMap({
          campaign: now.campaign,
          missionId: now.missionKey,
          battle: now.battle,
          units,
        }),
      )
      .then(
        (stored) => answer(stored, false),
        (error) => {
          logger.error('The map of this battle could not be read:', error);
          answer(undefined, true);
        },
      );
    return () => {
      open = false;
      clearTimeout(giveUp);
    };
  }, [key]);

  const current = read?.key === key ? read : undefined;
  return {
    reading: !!key && !current,
    stored: current?.stored,
    failed: !!current?.failed,
    retry: useCallback(() => setAttempt((count) => count + 1), []),
  };
}
