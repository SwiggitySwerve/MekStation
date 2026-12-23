/**
 * Disposable campaign and match stores for the history inspection tests.
 * The campaign archive is the restoration fixture's: a journal-mode solo
 * campaign with one settled battle and one suspended battle, written by
 * the real solo owners. `DurableMatchStore` then holds three hosted logs
 * built from those recorded events under new match ids: a completed match,
 * an active match, and an active match whose opening is rewritten to the
 * older v2 form that records no rules. Nothing else is authored.
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/event-store/spec.md
 */
import Database from 'better-sqlite3';
import { copyFileSync } from 'node:fs';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay';

import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { chooseCampaignAction } from '@/lib/campaign/battle/campaignAutomation';
import {
  commitSoloAction,
  simulateSoloBattle,
  stepSoloOpponent,
} from '@/lib/campaign/battle/soloEncounter';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';

export const AT = '2026-12-14T00:00:00.000Z';
export const HOSTED_DONE = 'hosted-done';
export const HOSTED_LIVE = 'hosted-live';
export const HOSTED_LEGACY = 'hosted-legacy';

export interface IHistoryStorePaths {
  readonly campaignPath: string;
  readonly matchPath: string;
  readonly campaignId: string;
  readonly soloDone: string;
  readonly soloLive: string;
}

function rekey(
  events: readonly IGameEvent[],
  from: string,
  to: string,
): IGameEvent[] {
  return JSON.parse(JSON.stringify(events).split(from).join(to));
}

/** Version 2 predates recorded rules, campaign conditions and turn sequencing. */
function legacyOpening(events: IGameEvent[]): IGameEvent[] {
  const [opening, ...rest] = events;
  const payload = JSON.parse(JSON.stringify(opening.payload)) as {
    replayFidelityVersion?: number;
    turnSequence?: unknown;
    config: Record<string, unknown>;
    units: Record<string, unknown>[];
  };
  payload.replayFidelityVersion = 2;
  delete payload.turnSequence;
  delete payload.config.houseRules;
  for (const unit of payload.units) delete unit.campaignCondition;
  return [{ ...opening, payload } as IGameEvent, ...rest];
}

function meta(matchId: string): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
  } as IMatchMeta;
}

export async function buildHistoryStores(
  dir: string,
): Promise<IHistoryStorePaths> {
  const campaignPath = path.join(dir, 'campaign.db');
  const matchPath = path.join(dir, 'matches.db');
  const access = freshAccess();
  let saves: { match_id: string; save: string }[];
  let soloDone: string;
  let soloLive: string;
  try {
    const db = openArchive(campaignPath);
    enrollArchive(access, 'journal', 13);
    const done = await archiveDeployment(access, 'deploy-alpha', ['alpha'], 2);
    soloDone = done.battle.session.id;
    simulateSoloBattle(access, soloDone, done.battle.session.events.length);
    applySoloBattle(access, soloDone);
    // Bravo alone: alpha's pilot may come out of the first battle wounded.
    const live = await archiveDeployment(access, 'suspended', ['bravo']);
    soloLive = live.battle.session.id;
    const rolled = commitSoloAction(
      access,
      soloLive,
      live.battle.session.events.length,
      {
        kind: 'AdvancePhase',
      },
    );
    // Keep a real two-event command for mid-command cut and gap tests.
    // In version 4 the winner chooses the first mover after the roll.
    const count = rolled.session.events.length;
    if (pendingInitiativeWinner(rolled.session) === GameSide.Opponent)
      stepSoloOpponent(access, soloLive, count);
    else
      commitSoloAction(access, soloLive, count, chooseCampaignAction(rolled));
    saves = db
      .prepare('SELECT match_id, save FROM solo_battles')
      .all() as typeof saves;
  } finally {
    closeArchive();
  }
  const eventsOf = (id: string): IGameEvent[] =>
    JSON.parse(saves.find((row) => row.match_id === id)!.save).events;

  const capability = new Database(campaignPath);
  const store = new DurableMatchStore({
    path: matchPath,
    capabilityDb: () => capability,
  });
  try {
    await store.createMatch(
      meta(HOSTED_DONE),
      rekey(eventsOf(soloDone), soloDone, HOSTED_DONE),
    );
    await store.closeMatch(HOSTED_DONE);
    await store.createMatch(
      meta(HOSTED_LIVE),
      rekey(eventsOf(soloLive), soloLive, HOSTED_LIVE),
    );
    await store.createMatch(
      meta(HOSTED_LEGACY),
      legacyOpening(rekey(eventsOf(soloLive), soloLive, HOSTED_LEGACY)),
    );
  } finally {
    store.getDatabase().close();
    capability.close();
  }
  return {
    campaignPath,
    matchPath,
    campaignId: access.campaignId,
    soloDone,
    soloLive,
  };
}

/**
 * Fresh writable copies changed by `mutate` (SQL or a function), then
 * reopened read-only for the inspection.
 */
export function openHistoryCopies(
  paths: IHistoryStorePaths,
  dir: string,
  mutate: {
    campaign?: string | ((db: Database.Database) => void);
    matches?: string | ((db: Database.Database) => void);
  } = {},
): {
  campaign: Database.Database;
  matches: Database.Database;
  files: { campaign: string; matches: string };
  close: () => void;
} {
  const files = {
    campaign: path.join(dir, 'campaign-copy.db'),
    matches: path.join(dir, 'matches-copy.db'),
  };
  copyFileSync(paths.campaignPath, files.campaign);
  copyFileSync(paths.matchPath, files.matches);
  for (const key of ['campaign', 'matches'] as const) {
    const change = mutate[key];
    if (!change) continue;
    const writable = new Database(files[key]);
    try {
      if (typeof change === 'string') writable.exec(change);
      else change(writable);
    } finally {
      writable.close();
    }
  }
  const campaign = new Database(files.campaign, {
    readonly: true,
    fileMustExist: true,
  });
  const matches = new Database(files.matches, {
    readonly: true,
    fileMustExist: true,
  });
  return {
    campaign,
    matches,
    files,
    close: () => {
      campaign.close();
      matches.close();
    },
  };
}
