/**
 * A solo campaign roster unit loses its frozen construction on the source
 * copy. Solo launch admitted that unit only with a bound copy, so the
 * suspended battle cannot settle without it and activation must block.
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import Database from 'better-sqlite3';

import { freshAccess } from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  commitSoloAction,
  loadSoloBattle,
  simulateSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

async function rehearseWithout(
  lost: string[],
  edit?: (db: Database.Database) => void,
) {
  const { input } = sample;
  const access = freshAccess();
  openArchive(input.campaign);
  enrollArchive(access, 'snapshot', 13);
  const suspended = await archiveDeployment(access, 'suspended', [
    'alpha',
    'bravo',
  ]);
  const id = suspended.battle.session.id;
  commitSoloAction(access, id, suspended.battle.session.events.length, {
    kind: 'AdvancePhase',
  });
  closeArchive();
  const db = new Database(input.campaign);
  edit?.(db);
  for (const unitId of lost)
    for (const table of [
      'campaign_unit_construction',
      'campaign_unit_assignment',
    ])
      db.prepare(`DELETE FROM ${table} WHERE campaign_id=? AND unit_id=?`).run(
        access.campaignId,
        unitId,
      );
  db.close();
  const { report, paths } = await rehearseCutover(
    { ...input, files: null, matches: null, browser: null },
    { getAccess: () => access },
  );
  // The settlement owner decides whether the staged copy can finish the battle.
  openArchive(paths.stage.campaign);
  try {
    simulateSoloBattle(
      access,
      id,
      loadSoloBattle(access, id).session.events.length,
    );
    applySoloBattle(access, id);
    return { report, settlement: 'settled' };
  } catch (error) {
    return { report, settlement: (error as Error).message };
  } finally {
    closeArchive();
  }
}

it('keeps a suspended solo battle with every frozen copy clean and settleable', async () => {
  const { report, settlement } = await rehearseWithout([]);
  expect(report.blockers).toEqual([]);
  expect(report.clean).toBe(true);
  expect(report.stages.converted).toMatchObject({
    constructions: 2,
    soloResumed: 1,
  });
  expect(settlement).toBe('settled');
}, 60000);

it('blocks when a deployed roster unit has lost its frozen construction', async () => {
  const { report, settlement } = await rehearseWithout(['bravo']);
  expect(settlement).toBe('Missing assigned campaign construction');
  expect(report.blockers).toContainEqual(
    expect.objectContaining({
      code: 'sqlite-link',
      reason: 'dangling-reference',
    }),
  );
  expect(report.clean).toBe(false);
  expect(report.stages.converted).toMatchObject({
    constructions: 1,
    links: expect.objectContaining({ dangling: 1, absent: 0 }),
  });
}, 60000);

it.each([
  [
    'pilot wounds',
    '$.body.rosterProjection.pilots[0].wounds',
    1,
    'Deployed unit or pilot no longer matches the roster',
  ],
  [
    'assigned copy',
    '$.body.unitMaxStates.alpha.assignedCopy.digest',
    'f'.repeat(64),
    'Assigned design changed since deployment',
  ],
] as const)(
  'blocks when the saved %s changed after deployment',
  async (_field, path, value, reason) => {
    const { report, settlement } = await rehearseWithout([], (db) => {
      db.prepare('UPDATE campaigns SET payload=json_set(payload,?,?)').run(
        path,
        value,
      );
    });
    expect(settlement).toBe(reason);
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
    expect(report.stages.converted.soloResumed).toBe(0);
    expect(report.stages.restored.soloResumed).toBe(0);
    expect(report.blockers).toContainEqual(
      expect.objectContaining({
        code: 'sqlite-history',
        reason: 'deployment-mismatch',
      }),
    );
  },
  60000,
);

it.each([
  ['no change', null],
  ['different owner', "UPDATE solo_battle_receipts SET owner_id='wrong-owner'"],
  [
    'different roster',
    "UPDATE solo_battle_receipts SET receipt=json_set(receipt,'$.unitIds[0]','wrong-unit')",
  ],
  [
    'duplicate pilot',
    "UPDATE solo_battle_receipts SET receipt=json_set(receipt,'$.pilotIds[0]',json_extract(receipt,'$.pilotIds[1]'))",
  ],
  [
    'different result',
    "UPDATE solo_battle_receipts SET receipt=json_set(receipt,'$.result',CASE json_extract(receipt,'$.result') WHEN 'victory' THEN 'defeat' ELSE 'victory' END)",
  ],
] as const)(
  'checks a settled battle against its receipt with %s',
  async (_case, sql) => {
    const { input } = sample;
    const access = freshAccess();
    const db = openArchive(input.campaign);
    try {
      enrollArchive(access, 'snapshot', 13);
      const { battle } = await archiveDeployment(access, 'finished', [
        'alpha',
        'bravo',
      ]);
      simulateSoloBattle(
        access,
        battle.session.id,
        battle.session.events.length,
      );
      const receipt = applySoloBattle(access, battle.session.id);
      expect(receipt.pilotIds).toHaveLength(2);
      if (sql) db.exec(sql);
    } finally {
      closeArchive();
    }
    const { report } = await rehearseCutover(
      { ...input, files: null, matches: null, browser: null },
      { getAccess: () => access },
    );
    if (sql) {
      expect(report.activationReady).toBe(false);
      expect(report.blockers).toContainEqual(
        expect.objectContaining({
          code: 'sqlite-history',
          reason: 'settlement-mismatch',
        }),
      );
      expect(JSON.stringify(report)).not.toContain('wrong-owner');
    } else {
      expect(report.blockers).toEqual([]);
      expect(report.activationReady).toBe(true);
    }
  },
  60000,
);
