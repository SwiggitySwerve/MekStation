/**
 * Real archive round trip. The only authored combat inputs are the enrollment,
 * deployment and commands. The campaign seed is the first whose two battles
 * damage the two units differently. No saved damage or replay edits.
 */
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { readSoloSource } from '@/lib/campaign/authority/soloAuthority';
import {
  damagedButDeployable,
  freshAccess,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  chooseCampaignAction,
  stepCampaignAutomation,
  playCampaignBattle,
} from '@/lib/campaign/battle/campaignAutomation';
import { campaignOutcome } from '@/lib/campaign/battle/campaignBattle';
import {
  loadSoloBattle,
  commitSoloAction,
  stepSoloOpponent,
  launchSoloOperation,
  simulateSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { GameSide, GameStatus } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { inventorySqliteLinks } from '../../links/inventorySqliteLinks';
import {
  createSqliteCopyRun,
  restoreSqliteCopyRun,
  verifySqliteCopyRun,
  inventorySqliteDatabase,
} from '../../sqlite';
import { prepareCampaignCutover } from '../prepareCampaignCutover';
import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from './campaignArchiveFixture';

it.each(['snapshot', 'journal'] as const)(
  'preserves two damaged instances, exact rolls, accepted actions and one settlement across a backup, conversion and independent restore (%s)',
  async (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'campaign-restore-'));
    const access = freshAccess();
    try {
      const { source, db, unitRef, desk } = await findBattle({
        needs: 'alpha and bravo damaged differently and both deployable',
        firstSeed: 11,
        play: async (seed) => {
          const input = join(dir, 'input-' + seed);
          mkdirSync(input);
          const source = join(input, 'company.db');
          const db = openArchive(source);
          const { unitRef } = enrollArchive(access, mode, seed);
          let deployable = true;
          for (const id of ['alpha', 'bravo']) {
            const { battle } = await archiveDeployment(
              access,
              'deploy-' + id,
              [id],
              id === 'alpha' ? 2 : 5,
            );
            const { session } = battle;
            const final = simulateSoloBattle(
              access,
              session.id,
              session.events.length,
            );
            applySoloBattle(access, session.id);
            deployable &&= damagedButDeployable(final, id);
          }
          const desk = soloOperationDesk(access);
          return { source, db, unitRef, desk, deployable };
        },
        fits: ({ deployable, desk: { units } }) =>
          deployable &&
          !isDeepStrictEqual(
            units[0].condition?.currentArmorPerLocation,
            units[1].condition?.currentArmorPerLocation,
          ),
      });
      expect(desk.receipts.map((row) => row.repairTickets > 0)).toEqual([
        true,
        true,
      ]);
      expect(desk.units.map((x) => x.readiness)).toEqual([
        'Damaged',
        'Damaged',
      ]);
      expect(desk.units[0].condition?.currentArmorPerLocation).not.toEqual(
        desk.units[1].condition?.currentArmorPerLocation,
      );
      const suspended = await archiveDeployment(access, 'suspended', [
        'alpha',
        'bravo',
      ]);
      const id = suspended.battle.session.id;
      const paused = commitSoloAction(
        access,
        id,
        suspended.battle.session.events.length,
        { kind: 'AdvancePhase' },
      );
      expect(paused.session.currentState.status).toBe(GameStatus.Active);
      expect(paused.commands).toHaveLength(1);
      const links = inventorySqliteLinks({ campaign: db });
      expect(links.findings).toEqual([]);
      expect(links.designs).toMatchObject([
        { designId: unitRef, currentVersion: 2 },
      ]);
      expect(links.battles).toHaveLength(3);
      expect(links.constructions).toMatchObject(
        ['alpha', 'bravo'].map((unitId) => ({
          unitId,
          unitRef,
          sourceVersion: 1,
          verified: true,
        })),
      );
      expect(links.campaigns[0].roster[0].combatStateSha256).not.toEqual(
        links.campaigns[0].roster[1].combatStateSha256,
      );
      const evidence = () =>
        db
          .prepare('SELECT match_id,save FROM solo_battles ORDER BY match_id')
          .all();
      const saved = evidence();
      const before = readSoloSource(db, access);
      const roster = soloOperationDesk(access);
      const pilots = () =>
        roster.pilots.map((p) => getPilotRepository().getById(p.pilotId));
      const careers = pilots();
      const earlier = desk.receipts.map((r) =>
        campaignOutcome(loadSoloBattle(access, r.matchId)),
      );
      const next = stepCampaignAutomation(paused);
      const expected = playCampaignBattle(next);
      expect(expected.session.currentState.status).toEqual(
        GameStatus.Completed,
      );
      expect(expected.diceState).not.toEqual(paused.diceState);
      closeArchive();
      const original = readFileSync(source);
      const options = {
        sources: [{ label: 'campaign', path: source }],
        destinationDir: join(dir, 'backup'),
        quiescence: { writersStopped: true as const },
      };
      const backup = await createSqliteCopyRun(options);
      expect((await createSqliteCopyRun(options)).reused).toBe(true);
      const trusted = {
        runDir: backup.runDir,
        expectedRunHash: backup.runHash,
      };
      const stage = await prepareCampaignCutover({
        ...trusted,
        stagingDir: join(dir, 'stage'),
      });
      const report = stage.convert({ getAccess: () => access });
      expect(report).toMatchObject([
        { campaignId: access.campaignId, status: 'active', unclaimed: false },
      ]);
      expect(stage.convert({ getAccess: () => access })).toEqual(report);

      async function continueFrom(path: string) {
        const restored = openArchive(path);
        expect(
          restored
            .prepare('SELECT match_id,save FROM solo_battles ORDER BY match_id')
            .all(),
        ).toEqual(saved);
        expect(inventorySqliteLinks({ campaign: restored })).toEqual(links);
        expect(readSoloSource(restored, access)).toEqual(before);
        expect(soloOperationDesk(access)).toEqual(roster);
        expect(pilots()).toEqual(careers);
        expect(() =>
          loadSoloBattle(freshAccess(access.campaignId), id),
        ).toThrow(/owner/);
        expect(
          desk.receipts.map((r) =>
            campaignOutcome(loadSoloBattle(access, r.matchId)),
          ),
        ).toEqual(earlier);
        expect(
          desk.receipts.map((r) => applySoloBattle(access, r.matchId)),
        ).toEqual(desk.receipts);
        expect(await launchSoloOperation(access, suspended.request)).toEqual(
          paused,
        );
        const loaded = loadSoloBattle(access, id);
        expect(loaded).toEqual(paused);
        const current = campaignActivation(loaded.session);
        const enemysTurn =
          pendingInitiativeWinner(loaded.session) === GameSide.Opponent ||
          (!!current &&
            loaded.session.currentState.units[current].side ===
              GameSide.Opponent);
        const actual = enemysTurn
          ? stepSoloOpponent(access, id, loaded.session.events.length)
          : commitSoloAction(
              access,
              id,
              loaded.session.events.length,
              chooseCampaignAction(loaded),
            );
        expect(actual).toEqual(next);
        const finished = simulateSoloBattle(
          access,
          id,
          actual.session.events.length,
        );
        expect(finished).toEqual(expected);
        expect(campaignOutcome(finished)).toEqual(campaignOutcome(expected));
        const receipt = applySoloBattle(access, id);
        const settled = inventorySqliteDatabase(restored).inventory;
        expect(applySoloBattle(access, id)).toEqual(receipt);
        expect(inventorySqliteDatabase(restored).inventory).toEqual(settled);
        expect(soloOperationDesk(access).receipts).toHaveLength(3);
        closeArchive();
        return receipt;
      }
      const staged = await continueFrom(stage.databases.campaign);
      const rollback = await restoreSqliteCopyRun({
        ...trusted,
        targetDir: join(dir, 'restored'),
      });
      expect(rollback.databases[0].differences).toEqual([]);
      const restored = await continueFrom(rollback.databases[0].path);
      expect(restored).toEqual({ ...staged, appliedAt: restored.appliedAt });
      expect((await verifySqliteCopyRun(trusted)).ok).toBe(true);
      expect(readFileSync(source).equals(original)).toBe(true);
    } finally {
      closeArchive();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  60000,
);
