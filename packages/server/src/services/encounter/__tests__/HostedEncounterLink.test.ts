/**
 * Hosted encounter link persistence rules (complete-encounters-without-page 4).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import {
  insertSoloBattle,
  type ISoloBattleRecord,
} from '@/services/campaignPersistence/SoloBattleStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IImportedBoard,
} from '@/types/encounter';

import {
  getEncounterRepository,
  resetEncounterRepository,
} from '../EncounterRepository';
import {
  completeHostedEncounter,
  isHostedEncounterLink,
  linkHostedEncounter,
  type IHostedEncounterLinkIdentity,
} from '../HostedEncounterLink';

let dir: string;
const db = () => getSQLiteService().getDatabase();

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hosted-encounter-link-'));
  resetEncounterRepository();
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
});

afterEach(async () => {
  resetEncounterRepository();
  resetSQLiteService();
  if (!dir.startsWith(path.join(tmpdir(), 'hosted-encounter-link-')))
    throw new Error('Unexpected cleanup path');
  await rm(dir, { recursive: true, force: true });
});

function newEncounter(): string {
  const created = getEncounterRepository().createEncounter({ name: 'Hosted' });
  if (!created.success || !created.id) throw new Error(created.error);
  return created.id;
}

function row(id: string) {
  const encounter = getEncounterRepository().getEncounterById(id);
  if (!encounter) throw new Error('missing');
  return encounter;
}

const identity = (
  encounterId: string,
  overrides: Partial<IHostedEncounterLinkIdentity> = {},
): IHostedEncounterLinkIdentity => ({
  encounterId,
  matchId: 'coop-match-1',
  campaignId: 'campaign-1',
  sessionId: 'session-1',
  missionId: 'mission-1',
  contractId: 'contract-1',
  scenarioId: 'scenario-1',
  requestFingerprint: 'fingerprint-1',
  ...overrides,
});

const match = (encounterId: string, active = true) => ({
  active,
  config: coopMissionMatchConfig(row(encounterId)),
});

const BOARD: IImportedBoard = {
  name: 'Hill',
  radius: 8,
  width: 17,
  height: 17,
  hexesOutside: 0,
  hexes: [{ coordinate: { q: 0, r: 0 }, elevation: 2, features: [] }],
  leftOut: [],
  simplified: [],
};

describe('linkHostedEncounter', () => {
  it('writes one link and Launched, and an identical retry writes nothing', async () => {
    const id = newEncounter();
    expect(isHostedEncounterLink(db(), id)).toBe(false);

    const created = linkHostedEncounter(db(), identity(id), match(id));

    expect(created).toMatchObject({
      kind: 'created',
      encounter: {
        status: EncounterStatus.Launched,
        gameSessionId: 'coop-match-1',
      },
    });
    expect(isHostedEncounterLink(db(), id)).toBe(true);
    expect(isHostedEncounterLink(db(), 'unrelated', 'coop-match-1')).toBe(true);
    expect(isHostedEncounterLink(db(), 'unrelated', 'other-match')).toBe(false);
    const linkedAt = row(id).updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));

    // Retry after the match stopped being active and its rules changed.
    expect(
      linkHostedEncounter(db(), identity(id), {
        active: false,
        config: { mapRadius: 99, turnLimit: 1, optionalRules: ['edited'] },
      }),
    ).toMatchObject({ kind: 'existing' });
    expect(row(id).updatedAt).toBe(linkedAt);
  });

  it('sends minefields to the match and refuses a match without them', () => {
    const id = newEncounter();
    getEncounterRepository().updateEncounter(id, {
      mapConfig: { minefields: { count: 8, density: 10 } },
    });
    const { minefields, ...without } = match(id).config;
    expect(minefields).toEqual({ count: 8, density: 10 });
    expect(
      linkHostedEncounter(db(), identity(id), {
        active: true,
        config: without,
      }),
    ).toMatchObject({ kind: 'refused' });
    expect(linkHostedEncounter(db(), identity(id), match(id))).toMatchObject({
      kind: 'created',
    });
  });

  it('sends the Cripple condition to the match and refuses a match without it', () => {
    const id = newEncounter();
    getEncounterRepository().updateEncounter(id, {
      victoryConditions: [
        { type: VictoryConditionType.Cripple, threshold: 40 },
        { type: VictoryConditionType.TurnLimit, turnLimit: 10 },
      ],
    });
    const { crippleThreshold, ...without } = match(id).config;
    expect(crippleThreshold).toBe(40);
    expect(
      linkHostedEncounter(db(), identity(id), {
        active: true,
        config: without,
      }),
    ).toMatchObject({ kind: 'refused' });
    expect(linkHostedEncounter(db(), identity(id), match(id))).toMatchObject({
      kind: 'created',
    });
  });

  it('sends Force Enemy Retreat to the match and refuses a match without it', () => {
    const id = newEncounter();
    getEncounterRepository().updateEncounter(id, {
      victoryConditions: [{ type: VictoryConditionType.Retreat }],
    });
    const { forceRetreat, ...without } = match(id).config;
    expect(forceRetreat).toBe(true);
    expect(
      linkHostedEncounter(db(), identity(id), {
        active: true,
        config: without,
      }),
    ).toMatchObject({ kind: 'refused' });
  });

  it('refuses a second encounter for the match and a second match for the encounter', () => {
    const first = newEncounter();
    const second = newEncounter();
    linkHostedEncounter(db(), identity(first), match(first));

    expect(
      linkHostedEncounter(db(), identity(second), match(second)),
    ).toMatchObject({ kind: 'refused', code: 'HOSTED_LINK_DUPLICATE' });
    expect(
      linkHostedEncounter(
        db(),
        identity(first, { matchId: 'coop-match-2' }),
        match(first),
      ),
    ).toMatchObject({ kind: 'refused', code: 'HOSTED_LINK_DUPLICATE' });
    expect(row(second).gameSessionId).toBeUndefined();
    expect(isHostedEncounterLink(db(), second)).toBe(false);
  });

  it('refuses the same pair when the accepted mission identity differs', () => {
    const id = newEncounter();
    linkHostedEncounter(db(), identity(id), match(id));
    for (const drift of [
      { missionId: 'mission-2' },
      { scenarioId: 'scenario-2' },
      { requestFingerprint: 'fingerprint-2' },
    ]) {
      expect(
        linkHostedEncounter(db(), identity(id, drift), match(id)),
      ).toMatchObject({ kind: 'refused', code: 'HOSTED_LINK_CONFLICT' });
    }
  });

  it('refuses an inactive match, other battles and mismatched settings without writing', () => {
    const id = newEncounter();
    expect(
      linkHostedEncounter(db(), identity(id), match(id, false)),
    ).toMatchObject({ code: 'HOSTED_LINK_MATCH_NOT_ACTIVE' });
    const config = coopMissionMatchConfig(row(id));
    for (const drift of [
      { mapRadius: config.mapRadius + 1 },
      { turnLimit: config.turnLimit + 1 },
      { optionalRules: ['fog'] },
      { terrain: TerrainPreset.Rough },
      { mapNumber: 7 },
      { board: BOARD },
    ]) {
      expect(
        linkHostedEncounter(db(), identity(id), {
          active: true,
          config: { ...config, ...drift },
        }),
      ).toMatchObject({ code: 'HOSTED_LINK_CONFIG_MISMATCH' });
    }
    // Another encounter already names this match id as its session.
    const other = newEncounter();
    db()
      .prepare(
        "UPDATE encounters SET status='launched', game_session_id=? WHERE id=?",
      )
      .run('coop-match-1', other);
    expect(linkHostedEncounter(db(), identity(id), match(id))).toMatchObject({
      code: 'HOSTED_LINK_SOLO_OVERLAP',
    });
    // An encounter launched into a local session cannot be re-pointed.
    const local = newEncounter();
    db()
      .prepare(
        "UPDATE encounters SET status='launched', game_session_id='local-session' WHERE id=?",
      )
      .run(local);
    expect(
      linkHostedEncounter(
        db(),
        identity(local, { matchId: 'coop-match-3' }),
        match(local),
      ),
    ).toMatchObject({ code: 'HOSTED_LINK_INVALID_STATUS' });
    expect(row(id).status).toBe(EncounterStatus.Draft);
    expect(isHostedEncounterLink(db(), id)).toBe(false);
    expect(
      linkHostedEncounter(db(), identity('missing-encounter'), {
        active: true,
        config,
      }),
    ).toMatchObject({ status: 404, code: 'HOSTED_LINK_ENCOUNTER_NOT_FOUND' });
  });
});

describe('solo battle overlap', () => {
  it('refuses a match id or encounter that a solo battle owns', () => {
    const solo = newEncounter();
    const id = newEncounter();
    db().transaction(() =>
      insertSoloBattle(db(), {
        campaignId: 'solo-campaign',
        ownerId: 'owner',
        launchId: 'launch-1',
        fingerprint: 'fp',
        encounterId: solo,
        matchId: 'coop-match-1',
        save: {} as ISoloBattleRecord['save'],
      }),
    )();

    expect(linkHostedEncounter(db(), identity(id), match(id))).toMatchObject({
      code: 'HOSTED_LINK_SOLO_OVERLAP',
    });
    expect(
      linkHostedEncounter(
        db(),
        identity(solo, { matchId: 'coop-match-9' }),
        match(solo),
      ),
    ).toMatchObject({ code: 'HOSTED_LINK_SOLO_OVERLAP' });
    expect(isHostedEncounterLink(db(), id, 'coop-match-1')).toBe(false);
  });
});

describe('completeHostedEncounter', () => {
  it('completes once; repeats and unlinked matches write nothing', async () => {
    const id = newEncounter();
    expect(completeHostedEncounter(db(), 'coop-match-1')).toBe('unlinked');
    linkHostedEncounter(db(), identity(id), match(id));

    expect(completeHostedEncounter(db(), 'coop-match-1')).toBe('completed');
    const completed = row(id);
    expect(completed).toMatchObject({
      status: EncounterStatus.Completed,
      gameSessionId: 'coop-match-1',
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(completeHostedEncounter(db(), 'coop-match-1')).toBe(
      'already-completed',
    );
    expect(row(id).updatedAt).toBe(completed.updatedAt);
    expect(completeHostedEncounter(db(), 'coop-other')).toBe('unlinked');
  });

  it('throws when the linked encounter no longer names the match', () => {
    const id = newEncounter();
    linkHostedEncounter(db(), identity(id), match(id));
    db()
      .prepare(
        "UPDATE encounters SET status='draft', game_session_id=NULL WHERE id=?",
      )
      .run(id);
    expect(() => completeHostedEncounter(db(), 'coop-match-1')).toThrow();
    expect(row(id).status).toBe(EncounterStatus.Draft);
  });
});
