/**
 * Solo pilot careers through the whole rehearsal. Settlement
 * (`applySoloBattle`) reads the career of every pilot the battle names on
 * the player side, and refuses one it cannot read or one that already
 * credits the battle when no receipt exists. A suspended or completed but
 * unsettled battle in that state must make the rehearsal unclean. Real
 * owners stage every sample, in a workspace and headless, in snapshot and
 * journal authority; each corruption changes one copied row, and actual
 * settlement on a separate writable copy agrees with the verdict.
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { setupSolo } from '@/lib/campaign/battle/__tests__/soloFixture';
import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  launchSoloEncounter,
  previewSoloEncounter,
  simulateSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { deleteCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { GameSide } from '@/types/gameplay';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import {
  inspectSqliteHistories,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
} from '../../histories';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

type Flow = 'workspace' | 'headless';

interface ISample {
  readonly access: ISoloCampaignAccess;
  readonly matchId: string;
  /** Events at launch, for completing a suspended copy. */
  readonly launchEvents: number;
  readonly players: readonly string[];
  readonly opponents: readonly string[];
  readonly launched: string;
  readonly completed: string;
  readonly settled: string;
}

let dir: string;
let copy = 0;
const samples = new Map<string, ISample>();
const key = (flow: Flow, mode: SoloMode) => `${flow}-${mode}`;

const sideRefs = (battle: ICampaignBattle, side: GameSide) =>
  battle.session.units
    .filter((unit) => unit.side === side)
    .map((unit) => unit.pilotRef ?? '');

async function stage(flow: Flow, mode: SoloMode): Promise<ISample> {
  const file = path.join(dir, `${key(flow, mode)}.db`);
  const keep = (state: string) => {
    closeArchive();
    const target = path.join(dir, `${key(flow, mode)}-${state}.db`);
    copyFileSync(file, target);
    openArchive(file);
    return target;
  };
  try {
    openArchive(file);
    let access: ISoloCampaignAccess;
    let battle: ICampaignBattle;
    if (flow === 'workspace') {
      access = freshAccess();
      enrollArchive(access, mode, 13);
      ({ battle } = await archiveDeployment(access, 'pending', ['alpha']));
    } else {
      const setup = setupSolo(mode);
      access = setup.access;
      const preview = previewSoloEncounter(access, setup.selection);
      battle = await launchSoloEncounter(access, {
        ...preview.request,
        launchId: 'headless-attempt',
      });
    }
    const matchId = battle.session.id;
    const launchEvents = battle.session.events.length;
    const launched = keep('launched');
    simulateSoloBattle(access, matchId, launchEvents);
    const completed = keep('completed');
    applySoloBattle(access, matchId);
    const settled = keep('settled');
    return {
      access,
      matchId,
      launchEvents,
      players: sideRefs(battle, GameSide.Player),
      opponents: sideRefs(battle, GameSide.Opponent),
      launched,
      completed,
      settled,
    };
  } finally {
    closeArchive();
  }
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'solo-pilot-careers-'));
  for (const flow of ['workspace', 'headless'] as const)
    for (const mode of ['snapshot', 'journal'] as const)
      samples.set(key(flow, mode), await stage(flow, mode));
}, 240000);

afterAll(() => {
  closeArchive();
  rmSync(dir, { recursive: true, force: true });
});

const sha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const UNREADABLE_CAREER = (id: string) =>
  `UPDATE pilots SET battle_records = 'not-a-career' WHERE id = ${quote(id)}`;
const CREDITED = (id: string, matchId: string) =>
  `UPDATE pilots SET battle_records = json_insert(battle_records, '$[#]',
    json_object('matchId', ${quote(matchId)})) WHERE id = ${quote(id)}`;
/** Another battle's record, as settlement wrote it, under another match. */
const EARLIER_RECORD = (id: string, record: string) =>
  `UPDATE pilots SET battle_records = json_insert(battle_records, '$[#]',
    json_set(json(${quote(record)}), '$.matchId', 'an-earlier-battle'))
    WHERE id = ${quote(id)}`;

/** A pilot removed from the vault by its owner, as the product does. */
const DELETE_PILOT = (id: string) => (file: string) => {
  openArchive(file);
  try {
    const removed = getPilotRepository().delete(id);
    if (!removed.success) throw new Error(removed.error);
  } finally {
    closeArchive();
  }
};

function mutated(
  source: string,
  change?: string | ((file: string) => void),
): string {
  const target = path.join(dir, `copy-${(copy += 1)}.db`);
  copyFileSync(source, target);
  if (typeof change === 'function') change(target);
  else if (change) {
    const sql = change;
    const db = new Database(target);
    try {
      db.exec(sql);
    } finally {
      db.close();
    }
  }
  return target;
}

async function rehearse(sample: ISample, file: string) {
  const fixture = await makeCopies();
  try {
    const { input } = fixture;
    copyFileSync(file, input.campaign);
    const sources = [input.campaign, input.matches];
    const before = sources.map(sha);
    const { report } = await rehearseCutover(
      { ...input, files: null, browser: null },
      { getAccess: () => sample.access },
    );
    expect(sources.map(sha)).toEqual(before);
    const text = JSON.stringify(report);
    expect(text).not.toContain(sample.access.credential);
    // Pilot names and stored careers never reach the report, even when the
    // owner's refusal would quote them.
    for (const content of ['Evelyn', 'not-a-career'])
      expect(text).not.toContain(content);
    return report;
  } finally {
    fixture.dispose();
  }
}

/** Actual settlement on a separate writable copy, completing it first. */
async function settle(sample: ISample, file: string, suspended: boolean) {
  openArchive(file);
  try {
    if (suspended)
      simulateSoloBattle(sample.access, sample.matchId, sample.launchEvents);
    return applySoloBattle(sample.access, sample.matchId);
  } finally {
    closeArchive();
  }
}

const PILOT_CODES = new Set<string>([
  'pilot-career-unreadable',
  'pilot-career-credited',
]);
const pilotBlockers = (
  report: Awaited<ReturnType<typeof rehearse>>,
): unknown[] =>
  report.blockers.filter(
    (blocker) => 'reason' in blocker && PILOT_CODES.has(String(blocker.reason)),
  );
const sorted = (blockers: readonly unknown[]) =>
  blockers.map((blocker) => JSON.stringify(blocker)).sort();

it.each(['snapshot', 'journal'] as const)(
  'keeps a removed headless %s campaign blocked even after settlement',
  async (mode) => {
    const s = samples.get(key('headless', mode))!;
    const id = s.access.campaignId;
    const removed = mutated(s.settled, (file) => {
      const db = openArchive(file);
      try {
        expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
        expect(
          db
            .prepare(
              'SELECT credential_hash IS NULL FROM solo_campaign_owners WHERE campaign_id=?',
            )
            .pluck()
            .get(id),
        ).toBe(1);
      } finally {
        closeArchive();
      }
    });
    const report = await rehearse(s, removed);
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
    expect(report.blockers).toContainEqual({
      code: 'missing-campaign',
      id,
      reason: 'solo_battle_receipts',
    });
    expect(report.blockers).toContainEqual({
      code: 'sqlite-history',
      id: `${SqliteHistoryKind.SoloBattle}:match/${s.matchId}`,
      reason: 'settlement-mismatch',
    });
  },
  60000,
);

describe.each(['workspace', 'headless'] as const)('%s flow', (flow) => {
  describe.each(['snapshot', 'journal'] as const)('%s authority', (mode) => {
    const sample = () => samples.get(key(flow, mode))!;
    const id = () =>
      `${SqliteHistoryKind.SoloBattle}:match/${sample().matchId}`;
    // The fixture's headless campaign has no workspace claim, which the
    // rehearsal always reports; a workspace campaign rehearses clean.
    const baseline = () =>
      flow === 'headless'
        ? [{ code: 'unclaimed-campaign', id: sample().access.campaignId }]
        : [];

    it('names a vault pilot for every player unit', () => {
      const s = sample();
      expect(s.players.length).toBeGreaterThan(0);
      for (const pilot of s.players) expect(pilot).not.toBe('');
      const db = new Database(s.launched, { readonly: true });
      try {
        for (const pilot of s.players)
          expect(
            db
              .prepare('SELECT count(*) FROM pilots WHERE id = ?')
              .pluck()
              .get(pilot),
          ).toBe(1);
      } finally {
        db.close();
      }
    });

    it('keeps legitimate careers clean, and settlement agrees', async () => {
      const s = sample();
      const [pilot] = s.players;
      const settledDb = new Database(s.settled, { readonly: true });
      const records = JSON.parse(
        settledDb
          .prepare('SELECT battle_records FROM pilots WHERE id = ?')
          .pluck()
          .get(pilot) as string,
      ) as { matchId: string }[];
      settledDb.close();
      const record = JSON.stringify(
        records.find((row) => row.matchId === s.matchId),
      );
      expect(record).toBeDefined();
      const earlier = EARLIER_RECORD(pilot, record);

      for (const [state, suspended] of [
        [s.launched, true],
        [s.completed, false],
      ] as const)
        for (const sql of [undefined, earlier]) {
          const report = await rehearse(s, mutated(state, sql));
          expect(report.blockers).toEqual(baseline());
          expect(report.clean).toBe(flow === 'workspace');
          await expect(
            settle(s, mutated(state, sql), suspended),
          ).resolves.toMatchObject({ matchId: s.matchId });
        }

      // A settled battle the pilot credits under its receipt, also once
      // the pilot is pruned: settlement returns the original receipt.
      for (const sql of [undefined, DELETE_PILOT(pilot)]) {
        const report = await rehearse(s, mutated(s.settled, sql));
        expect(pilotBlockers(report)).toEqual([]);
        expect(report.blockers).toEqual(baseline());
        await expect(
          settle(s, mutated(s.settled, sql), false),
        ).resolves.toMatchObject({ matchId: s.matchId });
      }
    }, 240000);

    it('ignores an opponent pilot that settlement never reads', async () => {
      const s = sample();
      for (const opponent of s.opponents) {
        const file = mutated(s.completed, DELETE_PILOT(opponent));
        const report = await rehearse(s, file);
        expect(pilotBlockers(report)).toEqual([]);
        expect(report.blockers).toEqual(baseline());
        await expect(
          settle(s, mutated(s.completed, DELETE_PILOT(opponent)), false),
        ).resolves.toMatchObject({ matchId: s.matchId });
      }
    }, 120000);

    it.each([
      ['deleted', 'unreadable', DELETE_PILOT],
      ['unparseable', 'unreadable', UNREADABLE_CAREER],
      ['already credited', 'credited', null],
    ] as const)(
      'blocks an unsettled battle whose pilot career is %s',
      async (_label, kind, change) => {
        const s = sample();
        const [pilot] = s.players;
        const sql = change ? change(pilot) : CREDITED(pilot, s.matchId);
        const reason = `pilot-career-${kind}`;
        for (const [state, suspended] of [
          [s.launched, true],
          [s.completed, false],
        ] as const) {
          const report = await rehearse(s, mutated(state, sql));
          expect(report.clean).toBe(false);
          expect(sorted(report.blockers)).toEqual(
            sorted([
              ...baseline(),
              { code: 'sqlite-history', id: id(), reason },
              ...(suspended ? [{ code: 'cannot-resume', id: s.matchId }] : []),
            ]),
          );
          expect(report.stages.restored.soloResumed).toBe(0);
          expect(report.stages.converted.soloResumed).toBe(0);
          await expect(
            settle(s, mutated(state, sql), suspended),
          ).rejects.toThrow(
            kind === 'credited' || change === DELETE_PILOT
              ? 'Missing or conflicting pilot career record'
              : SyntaxError,
          );
        }
      },
      240000,
    );

    /** The history inspection itself on a read-only copy, for details. */
    async function inspect(file: string) {
      const before = sha(file);
      const db = new Database(file, { readonly: true, fileMustExist: true });
      try {
        return await inspectSqliteHistories({ campaign: db });
      } finally {
        db.close();
        expect(sha(file)).toBe(before);
      }
    }
    const codesOf = (report: Awaited<ReturnType<typeof inspect>>) =>
      report.issues
        .filter((issue) => issue.historyId === id())
        .map((issue) => issue.code);

    it('never quotes a career its owner refuses', async () => {
      const s = sample();
      // Short enough that a JSON parse error would quote all of it.
      const marker = 'pvt-log';
      const report = await inspect(
        mutated(
          s.completed,
          `UPDATE pilots SET battle_records = '${marker}' WHERE id = ${quote(s.players[0])}`,
        ),
      );
      expect(codesOf(report)).toEqual([
        SqliteHistoryIssueCode.PilotCareerUnreadable,
      ]);
      expect(JSON.stringify(report)).not.toContain(marker);
    }, 60000);

    it("accepts only the battle's own receipt for a credited career", async () => {
      const s = sample();
      const sql = `UPDATE solo_battle_receipts SET owner_id = 'another-owner'
          WHERE match_id = ${quote(s.matchId)}`;
      const report = await inspect(mutated(s.settled, sql));
      expect(codesOf(report)).toContain(
        SqliteHistoryIssueCode.PilotCareerCredited,
      );
      expect(report.clean).toBe(false);
      await expect(settle(s, mutated(s.settled, sql), false)).rejects.toThrow();
    }, 60000);
  });
});

it('reports no pilot codes until the inspection knows them', () => {
  // Guards the literal codes above against a rename in the issue enum.
  const codes = Object.values(SqliteHistoryIssueCode) as string[];
  for (const code of PILOT_CODES) expect(codes).toContain(code);
});
