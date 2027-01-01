import type {
  BattleUnitManifestEntry,
  ICampaignLaunchRecord,
} from '@/types/campaign/BattleUnitManifest';
import type { IAssignment } from '@/types/force';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { withLaunchCrews } from '@/lib/campaign/battleUnitManifest';
import { GameSide } from '@/types/gameplay';

import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

type SentUnit = Pick<IAssignment, 'rosterUnitId' | 'pilotId'>;

/**
 * A finished battle whose log cannot be read, now or later. Its result stays
 * owed: nobody knows what is left of the units and people who were in it.
 */
export class UnreadableBattle extends Error {
  constructor(
    private readonly launch: ICampaignLaunchRecord | undefined,
    private readonly opening: IGameCreatedPayload | undefined,
    cause: unknown,
  ) {
    super(
      'The record of a finished battle cannot be read, so its result cannot be counted. The units and pilots that fought in it cannot fight again.',
      { cause },
    );
  }

  /** Whether one of these units, or somebody in it, may have been there. */
  mayHaveHeld(sent: readonly SentUnit[]): boolean {
    const manifest = this.launch?.manifest;
    if (!manifest?.complete || !this.opening?.units) return true;
    const there = (entries: Record<string, BattleUnitManifestEntry>) =>
      Object.values(entries).flatMap((entry) =>
        'rosterUnitId' in entry
          ? [entry.rosterUnitId, ...(entry.crewIds ?? [])]
          : [],
      );
    const held = new Set([
      ...there(manifest.units),
      ...this.opening.units
        .filter(({ side }) => side === GameSide.Player)
        .map(({ pilotRef }) => pilotRef),
    ]);
    const { units, pilots } = useCampaignRosterStore.getState();
    const crews = withLaunchCrews(
      Object.fromEntries(
        sent.flatMap(({ rosterUnitId }) =>
          rosterUnitId ? [[rosterUnitId, { rosterUnitId }]] : [],
        ),
      ),
      getCampaignStore().getState().campaign ?? {},
      units,
      pilots,
    );
    return [...there(crews), ...sent.map(({ pilotId }) => pilotId)].some(
      (id) => !!id && held.has(id),
    );
  }
}
