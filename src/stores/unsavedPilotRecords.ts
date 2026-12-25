/**
 * The awards and battle records a pilot save has not confirmed yet, one
 * localStorage entry per pilot. A save the browser cuts off (the page is left
 * or reloaded right after a battle, the server is away) leaves its entry, and
 * the next pilot list load puts it back and sends it again.
 */

import type { PilotWriteCampaign } from '@/lib/campaign/personnel/campaignPilotRecords';
import type { IPilot } from '@/types/pilot';

import { pilotWriteCampaign } from './campaign/campaignStoreAccessor';

type PilotRecords = Pick<IPilot, 'awards' | 'battleRecords'> & {
  /** The campaign they were saved for, as the page knew it then. */
  readonly campaign?: PilotWriteCampaign;
};

const PREFIX = 'mekstation:unsaved-pilot:';

/** Calls `run` with localStorage; undefined where there is none or it refuses. */
function withStorage<T>(run: (storage: Storage) => T): T | undefined {
  try {
    return typeof window === 'undefined' ? undefined : run(window.localStorage);
  } catch {
    return undefined;
  }
}

/**
 * Keep what a save is about to send. The returned function drops it once the
 * server has it or refused it, unless a later save (also from another tab)
 * replaced it.
 */
export function keepUnsavedRecords(
  id: string,
  records: PilotRecords,
): () => void {
  const key = PREFIX + id;
  const written = JSON.stringify(records);
  withStorage((storage) => storage.setItem(key, written));
  return () =>
    withStorage((storage) => {
      if (storage.getItem(key) === written) storage.removeItem(key);
    });
}

/** The pilot with the kept records its server copy lacks; the same pilot when there are none. */
function withUnsavedRecords(pilot: IPilot, kept: PilotRecords): IPilot {
  const awards = [...(pilot.awards ?? [])];
  for (const award of kept.awards ?? []) {
    const at = awards.findIndex((held) => held.awardId === award.awardId);
    if (at < 0) awards.push(award);
    else if (awards[at].timesEarned < award.timesEarned) awards[at] = award;
  }
  const held = new Set(pilot.battleRecords?.map((record) => record.matchId));
  const battleRecords = [
    ...(pilot.battleRecords ?? []),
    ...(kept.battleRecords ?? []).filter((record) => !held.has(record.matchId)),
  ];
  return { ...pilot, awards, battleRecords };
}

const isOutdated = (
  kept: PilotWriteCampaign | undefined,
  open: PilotWriteCampaign | null,
): boolean =>
  kept !== undefined &&
  kept.campaignId === open?.campaignId &&
  kept.corrections < open.corrections;

/**
 * Put the kept records back into a fresh pilot list, skipping the pilots in
 * `saving` (this page still holds and sends theirs). `restored` names the
 * pilots to save again, each with the campaign its entry was kept for. The
 * entry of a pilot who no longer exists is dropped, unless `pilots` may not be all of them (`complete` false).
 * So is one kept for the `open` campaign before its last battle correction,
 * which the server would refuse.
 */
export function restoreUnsavedRecords(
  pilots: readonly IPilot[],
  saving: ReadonlySet<string>,
  complete = true,
  open: PilotWriteCampaign | null = pilotWriteCampaign(),
): {
  readonly pilots: IPilot[];
  readonly restored: ReadonlyMap<string, PilotWriteCampaign | null>;
} {
  const kept = new Map<string, PilotRecords>();
  withStorage((storage) => {
    const known = new Set(pilots.map((pilot) => pilot.id));
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(PREFIX)) continue;
      const id = key.slice(PREFIX.length);
      if (saving.has(id)) continue;
      if (known.has(id)) {
        const records = JSON.parse(
          storage.getItem(key) ?? '{}',
        ) as PilotRecords;
        if (isOutdated(records.campaign, open)) storage.removeItem(key);
        else kept.set(id, records);
      } else if (complete) storage.removeItem(key);
    }
  });
  return {
    pilots: pilots.map((pilot) => {
      const records = kept.get(pilot.id);
      return records ? withUnsavedRecords(pilot, records) : pilot;
    }),
    restored: new Map(
      [...kept].map(([id, { campaign }]) => [id, campaign ?? null]),
    ),
  };
}
