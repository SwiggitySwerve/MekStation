/**
 * Phase 4 converted-copy fixture: an older schema-1 campaign save becomes a
 * solo campaign through the public migration ladder and `createSoloCampaign`
 * in a throwaway workspace.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';

import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { operationSettings } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { campaignOutcome } from '@/lib/campaign/battle/campaignBattle';
import {
  commitSoloAction,
  loadSoloBattle,
  simulateSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import {
  prepareSoloOperation,
  launchSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import {
  listCampaignSummaries,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { readCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import { resetForceRepository } from '@/services/forces/ForceRepository';
import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import { GameSide } from '@/types/gameplay';

import {
  convertOlderCampaignCopy,
  LegacyCopyRefusal,
  openIsolatedWorkspace,
  reviewLegacyRuleChoice,
  runConvertedSoloCopyStdin,
  type IIsolatedWorkspace,
} from '../convertedSoloCopy';
import { OLDER_CAMPAIGN, writeOlderCampaignInput } from '../olderCampaignInput';

const nondefault = {
  baseId: 'mekstation',
  baseVersion: 1,
  overrides: { rangedPenaltyPerWound: 0 },
} as const;

let dir: string;
let workspace: IIsolatedWorkspace;

function close() {
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetPilotRepository();
  resetSQLiteService();
}
function reopen() {
  close();
  workspace = openIsolatedWorkspace(dir);
  installNodeCanonicalUnitStatsResolver();
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'phase4-copy-'));
  reopen();
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const newAccess = (campaignId: string) => ({
  campaignId,
  credential: randomBytes(32).toString('hex'),
});
const db = () => getSQLiteService().getDatabase();
const campaignRows = () =>
  (db().prepare('SELECT count(*) AS n FROM campaigns').get() as { n: number })
    .n;

function stored(campaignId: string) {
  const read = readCampaign(campaignId);
  if (read.kind !== 'ok') throw new Error('converted copy unreadable');
  return read.record;
}

/** Every byte in the workspace, including the database and its WAL. */
function workspaceBytes(): string {
  getSQLiteService().getDatabase().pragma('wal_checkpoint(PASSIVE)');
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      readFileSync(join(entry.parentPath, entry.name)).toString('latin1'),
    )
    .join('\n');
}

function prepareCopyDeployment(
  access: ISoloCampaignAccess,
  commandId: string,
  rosterUnitIds: readonly string[],
) {
  const desk = soloOperationDesk(access);
  return prepareSoloOperation(access, {
    ...operationSettings,
    commandId,
    expected: desk.head,
    forceId: desk.forces[0].id,
    rosterUnitIds,
    offerId: desk.offers[0].id,
  });
}

// The converted browser journey hit the right torso and the combat reducer
// mirrored its structure under the rear armor arc. That mirror isn't an
// additional structure location in the Catapult's pinned construction.
it.each(['snapshot', 'journal'] as const)(
  'carries torso damage into a second %s deployment without changing the first replay',
  async (mode) => {
    const { access, launch, end, player, receipt, desk } = await findBattle({
      needs:
        "damage to the Catapult's right torso structure that leaves it deployable",
      firstSeed: 1,
      play: async (rngSeed) => {
        close();
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir);
        reopen();
        const older = writeOlderCampaignInput(workspace);
        const save = JSON.parse(readFileSync(older.path, 'utf8'));
        save.body.rngSeed = rngSeed;
        const { unitId } = OLDER_CAMPAIGN.roster[0];
        // No armor is left there, so the next hit reaches the structure.
        save.body.unitCombatStates[unitId].currentArmorPerLocation.right_torso =
          0;
        writeFileSync(older.path, JSON.stringify(save));
        const access = newAccess(older.campaignId);
        convertOlderCampaignCopy({
          workspace,
          inputPath: older.path,
          access,
          mode,
          ruleChoice: reviewLegacyRuleChoice({
            ...nondefault,
            overrides: { ...nondefault.overrides, hullDownCover: 'stack' },
          }),
        });
        const launch = (commandId: string) =>
          launchSoloOperation(
            access,
            prepareCopyDeployment(access, commandId, [unitId]),
          );
        const { session } = await launch('one');
        const player = session.units.find(
          (row) => row.side === GameSide.Player,
        )!;
        const { id, events } = session;
        const end = simulateSoloBattle(access, id, events.length);
        const receipt = applySoloBattle(access, id);
        reopen();
        const desk = soloOperationDesk(access);
        return { access, launch, end, player, receipt, desk };
      },
      fits: ({ end, player, desk }) => {
        const { structure } = end.session.currentState.units[player.id];
        const [catapult] = campaignOutcome(end).roster;
        return (
          structure.right_torso_rear !== undefined &&
          structure.right_torso < player.structureByLocation!.right_torso &&
          // A repair that waits for parts keeps it home as well.
          desk.units[0].status !== 'blocked' &&
          !catapult.destroyed &&
          catapult.destroyedLocations.length === 0 &&
          catapult.destroyedComponents.length === 0 &&
          catapult.pilotState.wounds === OLDER_CAMPAIGN.roster[0].pilotWounds
        );
      },
    });
    const { id } = end.session;
    const final = end.session.currentState.units[player.id];
    expect(final.structure.right_torso_rear).toBe(final.structure.right_torso);
    expect(player.structureByLocation).not.toHaveProperty('right_torso_rear');
    const condition = desk.units[0].condition!;
    const second = await launch('two');
    const deployed = second.session.units.find(
      (row) => row.side === GameSide.Player,
    )!;
    expect(condition.currentStructurePerLocation).not.toHaveProperty(
      'right_torso_rear',
    );
    expect(condition.currentStructurePerLocation.right_torso).toBe(
      final.structure.right_torso,
    );
    expect(condition.currentArmorPerLocation.right_torso_rear).toBe(
      final.armor.right_torso_rear,
    );
    expect(deployed.campaignCondition).toMatchObject({
      armor: final.armor,
      structure: condition.currentStructurePerLocation,
      ammo: condition.ammoRemaining,
      pilotWounds: 1,
    });
    expect(desk.repairs.some((ticket) => ticket.kind === 'armor')).toBe(true);
    expect(desk.repairs.some((ticket) => ticket.kind === 'ammo')).toBe(true);
    // A second engagement with no additional damage cannot reserve the same work twice.
    commitSoloAction(access, second.session.id, second.session.events.length, {
      kind: 'Concede',
      side: GameSide.Player,
    });
    const secondReceipt = applySoloBattle(access, second.session.id);
    reopen();
    expect(secondReceipt.repairTickets).toBe(0);
    expect(soloOperationDesk(access).repairs).toEqual(desk.repairs);
    expect(loadSoloBattle(access, id)).toEqual(end);
    expect(applySoloBattle(access, id)).toEqual(receipt);
  },
);

describe.each(['snapshot', 'journal'] as const)(
  'converted %s copy of a schema-1 save',
  (mode) => {
    it('keeps the original bytes, ids, history, condition and vault pilots, binds construction and deploys both units', async () => {
      const input = writeOlderCampaignInput(workspace);
      const bytes = readFileSync(input.path);
      const legacy = JSON.parse(bytes.toString('utf8'));
      expect(Object.keys(legacy).sort()).toEqual([
        'body',
        'campaignId',
        'originDeviceId',
        'savedAt',
        'schemaVersion',
        'version',
      ]);
      expect(legacy).toMatchObject({ schemaVersion: 1, version: 0 });
      expect(legacy.body.houseRules).toBeUndefined();

      const access = newAccess(input.campaignId);
      const report = convertOlderCampaignCopy({
        workspace,
        inputPath: input.path,
        access,
        mode,
        ruleChoice: reviewLegacyRuleChoice(nondefault),
      });
      expect(readFileSync(input.path)).toEqual(bytes);

      const record = stored(input.campaignId);
      const { houseRules, ...body } = record.body;
      expect(body).toEqual(legacy.body);
      expect(record).toMatchObject({
        schemaVersion: 2,
        campaignId: legacy.campaignId,
        originDeviceId: legacy.originDeviceId,
        savedAt: legacy.savedAt,
        authority: { role: 'source' },
      });
      expect(houseRules).toMatchObject({ ...nondefault, revision: 1 });
      expect(report).toMatchObject({
        campaignId: input.campaignId,
        mode,
        repeated: false,
        sourceSha256: sha256(bytes),
        conversion: { fromSchemaVersion: 1, toSchemaVersion: 2 },
        rules: { changes: [{ key: 'rangedPenaltyPerWound', value: 0 }] },
        counts: {
          units: 2,
          pilots: 2,
          forces: 1,
          missions: 2,
          rosterMissionRecords: 1,
          transactions: 2,
          combatStates: 1,
        },
      });
      expect(report.head.kind).toBe(mode === 'journal' ? 'head' : 'snapshot');

      const [damaged, ready] = OLDER_CAMPAIGN.roster;
      const condition = record.body.unitCombatStates[damaged.unitId];
      const maximum = record.body.unitMaxStates![damaged.unitId];
      expect(condition.ammoRemaining).not.toEqual(maximum.maxAmmoPerBin);
      expect(Object.keys(condition.ammoRemaining).length).toBeGreaterThan(0);
      expect(condition.currentArmorPerLocation).not.toEqual(
        maximum.maxArmorPerLocation,
      );
      expect(record.body.unitCombatStates[ready.unitId]).toBeUndefined();

      const roster = record.body.rosterProjection!;
      const pilotIds = roster.units.map((unit) => unit.pilotId!);
      for (const pilot of roster.pilots) {
        expect(getPilotRepository().getById(pilot.pilotId)).not.toBeNull();
        expect(pilot.pilotId).toMatch(/^pilot-/);
      }
      expect(pilotIds).toEqual(input.pilotIds);
      const ids = [
        input.campaignId,
        ...roster.units.map((unit) => unit.unitId),
        ...pilotIds,
        ...record.body.forces.map(([id]) => id),
        ...record.body.missions.map(([id]) => id),
      ];
      expect(new Set(ids).size).toBe(ids.length);
      for (const unit of roster.units)
        expect(
          readCampaignUnitConstruction(db(), input.campaignId, unit.unitId),
        ).toMatchObject({ unitRef: unit.unitRef, unitSource: 'canonical' });
      expect(findSoloWorkspace(db(), input.campaignId)).toMatchObject({
        digest: report.enrollmentDigest,
      });
      expect(JSON.stringify(report)).not.toContain(access.credential);
      expect(workspaceBytes()).not.toContain(access.credential);

      const review = prepareCopyDeployment(access, 'converted-copy-first', [
        damaged.unitId,
        ready.unitId,
      ]);
      expect(soloOperationDesk(access)).toMatchObject({
        operation: { kind: 'review', request: review },
        rules: { changes: [{ key: 'rangedPenaltyPerWound', value: 0 }] },
      });
      reopen();
      const { session, deployment } = await launchSoloOperation(access, review);
      expect(session.config.houseRules?.values.rangedPenaltyPerWound).toBe(0);
      const players = session.units.filter(
        (unit) => unit.side === GameSide.Player,
      );
      expect(players).toHaveLength(2);
      const byRoster = (rosterUnitId: string) => {
        const [sessionId] = Object.entries(deployment.unitManifest).find(
          ([, entry]) =>
            'rosterUnitId' in entry && entry.rosterUnitId === rosterUnitId,
        )!;
        return players.find((unit) => unit.id === sessionId)!;
      };
      for (const [index, unit] of OLDER_CAMPAIGN.roster.entries())
        expect(byRoster(unit.unitId).pilotRef).toBe(pilotIds[index]);
      expect(byRoster(damaged.unitId).campaignCondition).toMatchObject({
        armor: condition.currentArmorPerLocation,
        ammo: condition.ammoRemaining,
        pilotWounds: damaged.pilotWounds,
      });
      expect(byRoster(ready.unitId).campaignCondition).toMatchObject({
        armor: record.body.unitMaxStates![ready.unitId].maxArmorPerLocation,
        pilotWounds: 0,
      });
      expect(JSON.stringify(session)).not.toContain(access.credential);
    }, 60_000);
  },
);

it('repeats across a restart without duplicating the campaign, pilots or registration', () => {
  const input = writeOlderCampaignInput(workspace);
  const bytes = readFileSync(input.path);
  const access = newAccess(input.campaignId);
  const choice = reviewLegacyRuleChoice(nondefault);
  const options = {
    workspace,
    inputPath: input.path,
    access,
    mode: 'journal' as const,
    ruleChoice: choice,
  };
  const first = convertOlderCampaignCopy(options);
  const pilots = getPilotRepository().list().length;
  const record = stored(input.campaignId);
  reopen();
  expect(writeOlderCampaignInput(workspace)).toEqual(input);
  const second = convertOlderCampaignCopy({ ...options, workspace });
  expect(second).toEqual({ ...first, repeated: true });
  expect(getPilotRepository().list()).toHaveLength(pilots);
  expect(campaignRows()).toBe(1);
  expect(stored(input.campaignId)).toEqual(record);
  expect(readFileSync(input.path)).toEqual(bytes);
  expect(() =>
    convertOlderCampaignCopy({
      ...options,
      workspace,
      ruleChoice: reviewLegacyRuleChoice({ ...nondefault, overrides: {} }),
    }),
  ).toThrow(/different conversion/);
  expect(() =>
    convertOlderCampaignCopy({
      ...options,
      workspace,
      access: { ...access, credential: '1'.repeat(64) },
    }),
  ).toThrow(/owner/);
  expect(stored(input.campaignId)).toEqual(record);
});

type Legacy = Record<string, any>;
const refusals: ReadonlyArray<
  readonly [string, (legacy: Legacy) => Legacy, RegExp]
> = [
  [
    'a current record relabelled as older',
    (l) => ({ ...l, instanceId: 'host', authority: { role: 'source' } }),
    /schema-1 envelope/,
  ],
  ['a current schema', (l) => ({ ...l, schemaVersion: 2 }), /schema-1/],
  [
    'an unreviewed pre-versioned save',
    (l) => ({ ...l, schemaVersion: 0 }),
    /schema-1/,
  ],
  [
    'stored rules',
    (l) => ({ ...l, body: { ...l.body, houseRules: { baseId: 'x' } } }),
    /later schema/,
  ],
  [
    'a later body field',
    (l) => ({ ...l, body: { ...l.body, battleUnitManifests: {} } }),
    /later schema/,
  ],
  ['a server-stored row', (l) => ({ ...l, version: 3 }), /never stored/],
  [
    'session-keyed legacy damage',
    (l) => ({
      ...l,
      body: {
        ...l.body,
        unitCombatStates: {
          ...l.body.unitCombatStates,
          'player-1-catapult-cplt-c1': {
            ...Object.values(l.body.unitCombatStates)[0]!,
            unitId: 'player-1-catapult-cplt-c1',
          },
        },
      },
    }),
    /not attributed/,
  ],
  [
    'unsettled battle outcomes',
    (l) => ({ ...l, body: { ...l.body, pendingBattleOutcomes: [{}] } }),
    /unsettled/,
  ],
  [
    'a shared campaign',
    (l) => ({ ...l, body: { ...l.body, coopSession: { role: 'host' } } }),
    /shared/,
  ],
  [
    'a custom design',
    (l) => ({
      ...l,
      body: {
        ...l.body,
        rosterProjection: {
          ...l.body.rosterProjection,
          units: l.body.rosterProjection.units.map((unit: Legacy) => ({
            ...unit,
            unitSource: 'custom',
          })),
        },
      },
    }),
    /canonical/,
  ],
  [
    'a pilot missing from the vault',
    (l) => ({
      ...l,
      body: {
        ...l.body,
        rosterProjection: {
          ...l.body.rosterProjection,
          pilots: l.body.rosterProjection.pilots.map(
            (pilot: Legacy, index: number) =>
              index ? pilot : { ...pilot, pilotId: 'pilot-not-in-vault' },
          ),
          units: l.body.rosterProjection.units.map(
            (unit: Legacy, index: number) =>
              index ? unit : { ...unit, pilotId: 'pilot-not-in-vault' },
          ),
        },
      },
    }),
    /vault/,
  ],
  [
    'an id shared by a unit and a mission',
    (l) => ({
      ...l,
      body: {
        ...l.body,
        missions: l.body.missions.map(
          ([id, mission]: [string, Legacy], index: number) =>
            index
              ? [id, mission]
              : [
                  OLDER_CAMPAIGN.roster[0].unitId,
                  { ...mission, id: OLDER_CAMPAIGN.roster[0].unitId },
                ],
        ),
      },
    }),
    /distinct/,
  ],
];

describe('refuses unsupported or unsafe input without writing', () => {
  it.each(refusals)('%s', (_label, change, message) => {
    const input = writeOlderCampaignInput(workspace);
    const legacy = JSON.parse(readFileSync(input.path, 'utf8'));
    const path = join(dir, 'older-input', 'altered.json');
    writeFileSync(path, JSON.stringify(change(legacy)));
    const pilots = getPilotRepository().list().length;
    const run = () =>
      convertOlderCampaignCopy({
        workspace,
        inputPath: path,
        access: newAccess(input.campaignId),
        mode: 'snapshot',
        ruleChoice: reviewLegacyRuleChoice(nondefault),
      });
    expect(run).toThrow(LegacyCopyRefusal);
    expect(run).toThrow(message);
    expect(campaignRows()).toBe(0);
    expect(hasSoloBinding(db(), input.campaignId)).toBe(false);
    expect(getPilotRepository().list()).toHaveLength(pilots);
  });

  it('requires an explicit, reviewed rule choice for a save that predates rule selection', () => {
    const input = writeOlderCampaignInput(workspace);
    const base = {
      workspace,
      inputPath: input.path,
      access: newAccess(input.campaignId),
      mode: 'snapshot' as const,
    };
    expect(() =>
      convertOlderCampaignCopy({ ...base, ruleChoice: undefined }),
    ).toThrow(/predates battle rule selection/);
    expect(() =>
      convertOlderCampaignCopy({
        ...base,
        ruleChoice: {
          selection: nondefault,
          reviewedDigest: reviewLegacyRuleChoice({
            ...nondefault,
            overrides: {},
          }).reviewedDigest,
        },
      }),
    ).toThrow(/reviewed/);
    expect(campaignRows()).toBe(0);
  });

  it('refuses another campaign id, input outside the workspace and a shared database', () => {
    const input = writeOlderCampaignInput(workspace);
    const ruleChoice = reviewLegacyRuleChoice(nondefault);
    expect(() =>
      convertOlderCampaignCopy({
        workspace,
        inputPath: input.path,
        access: newAccess('another-campaign'),
        mode: 'snapshot',
        ruleChoice,
      }),
    ).toThrow(/campaign id/);
    const outside = mkdtempSync(join(tmpdir(), 'phase4-outside-'));
    try {
      const path = join(outside, 'older.json');
      writeFileSync(path, readFileSync(input.path));
      expect(() =>
        convertOlderCampaignCopy({
          workspace,
          inputPath: path,
          access: newAccess(input.campaignId),
          mode: 'snapshot',
          ruleChoice,
        }),
      ).toThrow(/workspace/);
      expect(() => openIsolatedWorkspace(outside)).toThrow(/another database/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
    close();
    expect(() => openIsolatedWorkspace(process.cwd())).toThrow(/temporary/);
    expect(getSQLiteService().isInitialized()).toBe(false);
    expect(campaignRows).toThrow();
  });

  it('rolls back the campaign, binding and construction when registration fails', () => {
    const input = writeOlderCampaignInput(workspace);
    const options = {
      workspace,
      inputPath: input.path,
      access: newAccess(input.campaignId),
      mode: 'journal' as const,
      ruleChoice: reviewLegacyRuleChoice(nondefault),
    };
    expect(() =>
      convertOlderCampaignCopy({
        ...options,
        register: () => {
          throw new Error('registration refused');
        },
      }),
    ).toThrow(/registration refused/);
    expect(campaignRows()).toBe(0);
    expect(hasSoloBinding(db(), input.campaignId)).toBe(false);
    expect(
      readCampaignUnitConstruction(
        db(),
        input.campaignId,
        OLDER_CAMPAIGN.roster[0].unitId,
      ),
    ).toBeNull();
    expect(convertOlderCampaignCopy(options).repeated).toBe(false);
    expect(listCampaignSummaries().summaries).toHaveLength(1);
  });
});

it.each(['../other', '', 'pw-100-0\\..\\x', 'pw-100-101'])(
  'refuses a missing or invalid Playwright run %j without ever opening a fallback database',
  async (run) => {
    close();
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      PLAYWRIGHT_E2E_RUN_ID: run,
    });
    try {
      const request = {
        op: 'prepare-playwright',
        workspaceDir: dir,
        credential: randomBytes(32).toString('hex'),
        mode: 'snapshot',
        ruleChoice: reviewLegacyRuleChoice(nondefault),
      };
      await expect(
        runConvertedSoloCopyStdin(
          Readable.from([JSON.stringify(request)]),
          new PassThrough(),
        ),
      ).rejects.toThrow(/Playwright/);
      expect(getSQLiteService().isInitialized()).toBe(false);
    } finally {
      env.restore();
    }
  },
);

it('takes the credential only on stdin and never writes it to stdout', async () => {
  const reviewed = new PassThrough();
  let review = '';
  reviewed.on('data', (chunk) => (review += chunk));
  await runConvertedSoloCopyStdin(
    Readable.from([JSON.stringify({ op: 'review', selection: nondefault })]),
    reviewed,
  );
  expect(JSON.parse(review)).toEqual(reviewLegacyRuleChoice(nondefault));
  const credential = randomBytes(32).toString('hex');
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk) => (text += chunk));
  close();
  await runConvertedSoloCopyStdin(
    Readable.from([
      JSON.stringify({
        workspaceDir: dir,
        credential,
        mode: 'snapshot',
        ruleChoice: reviewLegacyRuleChoice(nondefault),
      }),
    ]),
    output,
  );
  expect(text).not.toContain(credential);
  const report = JSON.parse(text);
  expect(report).toMatchObject({
    campaignId: OLDER_CAMPAIGN.campaignId,
    repeated: false,
  });
  expect(getSQLiteService().getConfig().path).toBe(
    openIsolatedWorkspace(dir).databasePath,
  );
  expect(
    getPilotRepository()
      .list()
      .map((pilot) => pilot.id),
  ).toEqual(
    expect.arrayContaining(report.roster.map((u: Legacy) => u.pilotId)),
  );
});
