import { isDeepStrictEqual } from 'node:util';

import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

/**
 * A real engine battle on the reviewed operation path destroys one player
 * unit and kills its pilot. That unit deploys with no head armor left. Settlement applies that loss once across an
 * interrupted write, restarts and a lost acknowledgement, and the next
 * deployment accepts only the survivor.
 *
 * The campaign date is pinned at enrollment, and the seed is the first whose
 * battle holds that casualty.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 * @spec openspec/specs/pilot-system/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';

import { playCampaignBattle } from '../campaignAutomation';
import { campaignOutcome, type ICampaignBattle } from '../campaignBattle';
import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, restart } from './soloFixture';
import {
  enrollSeededPair,
  expectSameSoloPlay,
  soloHeadPosition,
  freshAccess,
  operationSettings,
  saveProgress,
} from './soloOperationsFixture';
import { legacySoloOpening } from './soloPlayFixture';

const settings = {
  ...operationSettings,
  radius: 4,
  turnLimit: 2,
  opponentRef: 'hunchback-hbk-4g',
};

function operation(
  desk: ISoloOperationDesk,
  commandId: string,
  rosterUnitIds: string[],
) {
  return {
    ...settings,
    commandId,
    rosterUnitIds,
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}

/** Launch alpha's Locust and bravo's Atlas, whose head armor is already gone. */
async function launchPair(mode: SoloMode, rngSeed: number, turnLimit = 2) {
  const access = freshAccess();
  enrollSeededPair(access, mode, {
    currentDate: '2026-01-01T00:00:00.000Z',
    rngSeed,
  });
  const design = adaptUnitFromData(
    getNodeCanonicalUnitService().getByIdSync('atlas-as7-d', { strict: true })!,
  );
  saveProgress(access, (body) => ({
    ...body,
    unitCombatStates: {
      ...body.unitCombatStates,
      bravo: createInitialCombatState({
        unitId: 'bravo',
        armorPerLocation: { ...design.armor, head: 0 },
        structurePerLocation: design.structure,
        ammoPerBin: body.unitMaxStates!.bravo.maxAmmoPerBin,
      }),
    },
  }));
  const first = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operation(first, 'casualty', ['alpha', 'bravo']),
    turnLimit,
  });
  return { access, first, opened: await launchSoloOperation(access, review) };
}

/** Bravo's head is destroyed and its pilot killed. Alpha can deploy again. */
function onlyBravoLost({ final }: { readonly final: ICampaignBattle }) {
  const { roster } = campaignOutcome(final);
  const bravo = roster.find((row) => row.rosterUnitId === 'bravo')!;
  const alpha = roster.find((row) => row.rosterUnitId === 'alpha')!;
  return (
    final.session.currentState.result?.winner === 'draw' &&
    bravo.pilotState.killed &&
    bravo.destroyedLocations.includes('head') &&
    !alpha.destroyed &&
    alpha.destroyedLocations.length === 0 &&
    alpha.destroyedComponents.length === 0 &&
    alpha.pilotState.wounds === 0
  );
}
const casualty =
  "bravo's Atlas losing its head and pilot while alpha's Locust and pilot survive";

it('plays the same casualty battle in both storage modes, credits it once and deploys only the survivor', async () => {
  await expectSameSoloPlay(async (mode) => {
    const { access, first, session, final } = await findSoloBattle({
      needs: casualty,
      firstSeed: 16,
      play: async (seed) => {
        const { opened, ...launched } = await launchPair(mode, seed);
        const { session } = opened;
        const final = simulateSoloBattle(
          launched.access,
          session.id,
          session.events.length,
        );
        return { ...launched, session, final };
      },
      fits: onlyBravoLost,
    });
    const assigned = (unitId: string) =>
      first.units.find((row) => row.unit.unitId === unitId)!.unit.pilotId!;
    const alphaPilot = assigned('alpha');
    const bravoPilot = assigned('bravo');
    const reserve = first.pilots.find((pilot) => !pilot.assignedUnitId)!;
    expect(new Set([alphaPilot, bravoPilot, reserve.pilotId]).size).toBe(3);

    const { id } = session;
    const outcome = campaignOutcome(final);
    const atlas = outcome.roster.find((row) => row.rosterUnitId === 'bravo')!;
    const locust = outcome.roster.find((row) => row.rosterUnitId === 'alpha')!;
    expect(atlas).toMatchObject({
      destroyed: true,
      pilotRef: bravoPilot,
      pilotState: { killed: true, finalStatus: PilotFinalStatus.KIA },
    });
    expect(locust).toMatchObject({
      destroyed: false,
      pilotRef: alphaPilot,
      pilotState: {
        killed: false,
        wounds: 0,
        finalStatus: PilotFinalStatus.Active,
      },
    });
    expect(final.session.events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.UnitDestroyed,
        payload: expect.objectContaining({ unitId: atlas.unitId }),
      }),
    );

    restart();
    expect(loadSoloBattle(access, id)).toEqual(final);
    const source = () => readSoloSource(soloDatabase(), access);
    const vault = () =>
      [alphaPilot, bravoPilot, reserve.pilotId].map((pilotId) =>
        getPilotRepository().getById(pilotId),
      );
    const before = source();
    const beforeVault = vault();
    soloDatabase()
      .exec(`CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON solo_battle_receipts
  BEGIN SELECT RAISE(ABORT,'interrupted receipt'); END`);
    expect(() => applySoloBattle(access, id)).toThrow(/interrupted receipt/);
    expect(source()).toEqual(before);
    expect(vault()).toEqual(beforeVault);

    restart();
    const receipt = applySoloBattle(access, id);
    expect(receipt).toMatchObject({
      matchId: id,
      result: 'draw',
      payment: first.offers[0].draw,
      unitIds: ['alpha', 'bravo'],
      pilotIds: [alphaPilot, bravoPilot],
    });
    const applied = source();
    const { body } = applied.record;
    const alphaHit = !isDeepStrictEqual(
      body.unitCombatStates.alpha.currentArmorPerLocation,
      body.unitMaxStates!.alpha.maxArmorPerLocation,
    );
    expect(body.processedBattleIds).toEqual([id]);
    expect(
      body.rosterProjection!.units.map((unit) => [
        unit.unitId,
        unit.readiness,
        unit.pilotId,
      ]),
    ).toEqual([
      ['alpha', alphaHit ? 'Damaged' : 'Ready', alphaPilot],
      ['bravo', 'Destroyed', bravoPilot],
    ]);
    const roster = new Map(
      body.rosterProjection!.pilots.map((pilot) => [pilot.pilotId, pilot]),
    );
    expect(roster.get(bravoPilot)).toMatchObject({
      status: CampaignPilotStatus.KIA,
      wounds: atlas.pilotState.wounds,
      campaignMissions: 1,
    });
    expect(roster.get(alphaPilot)).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      campaignMissions: 1,
      assignedUnitId: 'alpha',
    });
    expect(roster.get(reserve.pilotId)).toEqual(reserve);
    expect(body.unitCombatStates.bravo).toMatchObject({
      combatReady: false,
      lastCombatOutcomeId: id,
    });
    expect(body.unitCombatStates.bravo.destroyedLocations).toContain('head');
    expect(body.unitCombatStates.alpha).toMatchObject({
      combatReady: true,
      destroyedLocations: [],
      lastCombatOutcomeId: id,
      ammoRemaining: locust.ammoRemaining,
    });
    const [alphaCareer, bravoCareer, reserveCareer] = vault();
    expect(bravoCareer!.battleRecords).toEqual([
      expect.objectContaining({ matchId: id, survived: false, result: 'draw' }),
    ]);
    expect(alphaCareer!.battleRecords).toEqual([
      expect.objectContaining({ matchId: id, survived: true, result: 'draw' }),
    ]);
    expect(reserveCareer).toEqual(beforeVault[2]);
    expect(applied.head.kind).toBe(mode === 'journal' ? 'head' : 'snapshot');
    expect(soloHeadPosition(applied.head)).toBe(
      soloHeadPosition(before.head) + 1,
    );
    if (mode === 'journal') {
      expect(applied.journalState?.rosterUnits.bravo.status).toBe('destroyed');
      expect(applied.journalState?.rosterUnits.alpha.status).toBe(
        alphaHit ? 'damaged' : 'operational',
      );
    }
    const settledVault = vault();

    restart();
    const next = soloOperationDesk(access);
    const verdict = (unitId: string) =>
      next.units.find((row) => row.unit.unitId === unitId)!;
    expect(verdict('bravo')).toMatchObject({
      readiness: 'Destroyed',
      status: 'blocked',
    });
    expect(verdict('bravo').reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['unit_destroyed', 'pilot_unavailable']),
    );
    expect(
      verdict('alpha').reasons.filter(
        (reason) => reason.severity === 'blocker',
      ),
    ).toEqual([]);
    expect(next).toMatchObject({ operation: null, receipts: [receipt] });
    expect(() =>
      applySoloBattle({ ...access, credential: '0'.repeat(64) }, id),
    ).toThrow(/owner/);
    expect(applySoloBattle(access, id)).toEqual(receipt);
    expect(source()).toEqual(applied);
    expect(vault()).toEqual(settledVault);

    expect(() =>
      prepareSoloOperation(access, operation(next, 'lost-unit', ['bravo'])),
    ).toThrow(/destroyed/);
    expect(soloOperationDesk(access)).toEqual(next);
    const nextReview = prepareSoloOperation(
      access,
      operation(next, 'survivor', ['alpha']),
    );
    const nextBattle = await launchSoloOperation(access, nextReview);
    const deployed = nextBattle.session.units.filter(
      (unit) => unit.side === GameSide.Player,
    );
    expect(deployed.map((unit) => [unit.pilotRef, unit.unitRef])).toEqual([
      [alphaPilot, 'locust-lct-1v'],
    ]);
    expect(deployed[0].campaignCondition).toMatchObject({
      pilotWounds: 0,
      ammo: body.unitCombatStates.alpha.ammoRemaining,
    });
    expect(applySoloBattle(access, id)).toEqual(receipt);
    expect(source().record.body.processedBattleIds).toEqual([id]);
    return final;
  });
}, 60000);

it('still reproduces a v3 head-destruction KIA casualty on sequencedTurns=false', async () => {
  await expectSameSoloPlay(async (mode) => {
    const { first, final } = await findSoloBattle({
      needs: casualty,
      firstSeed: 9,
      play: async (seed) => {
        const { first, opened } = await launchPair(mode, seed, 3);
        return { first, final: playCampaignBattle(legacySoloOpening(opened)) };
      },
      fits: onlyBravoLost,
    });
    const assigned = (unitId: string) =>
      first.units.find((row) => row.unit.unitId === unitId)!.unit.pilotId!;
    const alphaPilot = assigned('alpha');
    const bravoPilot = assigned('bravo');
    const outcome = campaignOutcome(final);
    const atlas = outcome.roster.find((row) => row.rosterUnitId === 'bravo')!;
    const locust = outcome.roster.find((row) => row.rosterUnitId === 'alpha')!;
    expect(atlas).toMatchObject({
      destroyed: true,
      pilotRef: bravoPilot,
      pilotState: { killed: true, finalStatus: PilotFinalStatus.KIA },
    });
    expect(atlas.destroyedLocations).toContain('head');
    expect(locust).toMatchObject({
      destroyed: false,
      pilotRef: alphaPilot,
      pilotState: {
        killed: false,
        wounds: 0,
        finalStatus: PilotFinalStatus.Active,
      },
    });
    return final;
  });
}, 60000);
