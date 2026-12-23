/**
 * A real engine battle on the reviewed operation path damages one player
 * unit without destroying it. Settlement saves that damage and queues repair
 * work, and the damaged unit stays deployable. The next deployment opens with
 * exactly the saved condition. A concession then settles a second battle
 * that adds no damage, so the carried damage and repair work must not be
 * counted twice, across retries and restarts.
 *
 * The campaign date is pinned at enrollment, and the seed is the first whose
 * battle damages the unit that way.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 * @spec openspec/specs/pilot-system/spec.md
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { GameSide, GameStatus } from '@/types/gameplay';

import { campaignOutcome } from '../campaignBattle';
import { commitSoloAction, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, restart } from './soloFixture';
import {
  damagedButDeployable,
  enrollSeededPair,
  expectSameSoloPlay,
  soloHeadPosition,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

const settings = {
  ...operationSettings,
  radius: 4,
  turnLimit: 2,
  opponentRef: 'locust-lct-1v',
};

function operation(desk: ISoloOperationDesk, commandId: string) {
  return {
    ...settings,
    commandId,
    rosterUnitIds: ['alpha'],
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}

const sum = (values: Readonly<Record<string, number>>) =>
  Object.values(values).reduce((total, value) => total + value, 0);

/** Enroll, then fight the first mission with alpha alone. */
async function fightOnce(mode: SoloMode, rngSeed: number) {
  const access = freshAccess();
  enrollSeededPair(access, mode, {
    currentDate: '2026-01-01T00:00:00.000Z',
    rngSeed,
  });
  const enrolled = readSoloSource(soloDatabase(), access);
  const first = soloOperationDesk(access);
  const enrolledCareers = new Map(
    first.pilots.map(({ pilotId }) => [
      pilotId,
      getPilotRepository().getById(pilotId),
    ]),
  );
  const review = prepareSoloOperation(access, operation(first, 'damage'));
  const { session } = await launchSoloOperation(access, review);
  const { id, events } = session;
  const firstFinal = simulateSoloBattle(access, id, events.length);
  return { access, enrolled, enrolledCareers, first, firstFinal };
}

it('plays the same damaging battle in both storage modes, redeploys the survivor and settles twice without duplicating repairs', async () => {
  await expectSameSoloPlay(async (mode) => {
    const { access, enrolled, enrolledCareers, first, firstFinal } =
      await findSoloBattle({
        needs: 'alpha damaged, still deployable and its pilot unwounded',
        firstSeed: 13,
        play: (seed) => fightOnce(mode, seed),
        fits: ({ firstFinal }) => damagedButDeployable(firstFinal),
      });
    const source = () => readSoloSource(soloDatabase(), access);
    const assigned = (unitId: string) =>
      first.units.find((row) => row.unit.unitId === unitId)!.unit.pilotId!;
    const alphaPilot = assigned('alpha');
    const bravoPilot = assigned('bravo');
    const reserve = first.pilots.find((pilot) => !pilot.assignedUnitId)!;
    const vault = () =>
      [alphaPilot, bravoPilot, reserve.pilotId].map((pilotId) =>
        getPilotRepository().getById(pilotId),
      );

    // First battle: the real engine damages the deployed Locust.
    const firstId = firstFinal.session.id;
    const firstOutcome = campaignOutcome(firstFinal);
    expect(firstOutcome.roster).toEqual([
      expect.objectContaining({
        rosterUnitId: 'alpha',
        destroyed: false,
        pilotRef: alphaPilot,
        pilotState: expect.objectContaining({ killed: false, wounds: 0 }),
      }),
    ]);

    restart();
    const firstReceipt = applySoloBattle(access, firstId);
    expect(firstReceipt).toMatchObject({
      matchId: firstId,
      unitIds: ['alpha'],
      pilotIds: [alphaPilot],
    });
    expect(firstReceipt.repairTickets).toBeGreaterThan(0);
    const settled = source();
    const settledBody = settled.record.body;
    const damage = settledBody.unitCombatStates.alpha;
    const limits = settledBody.unitMaxStates!.alpha;
    expect(damage).toMatchObject({
      unitId: 'alpha',
      combatReady: true,
      destroyedLocations: [],
      destroyedComponents: [],
      lastCombatOutcomeId: firstId,
    });
    // Actual armor damage, carried from the battle's final state.
    expect(sum(damage.currentArmorPerLocation)).toBeLessThan(
      sum(limits.maxArmorPerLocation),
    );
    expect(limits.assignedCopy).toMatchObject({ unitRef: 'locust-lct-1v' });
    const firstTickets = settledBody.repairQueue!;
    expect(firstTickets).toHaveLength(firstReceipt.repairTickets);
    expect(
      firstTickets.map((ticket) => [ticket.unitId, ticket.matchId]),
    ).toEqual(firstTickets.map(() => ['alpha', firstId]));
    expect(
      settledBody.rosterProjection!.units.map((unit) => [
        unit.unitId,
        unit.readiness,
        unit.pilotId,
        unit.unitRef,
      ]),
    ).toEqual([
      ['alpha', 'Damaged', alphaPilot, 'locust-lct-1v'],
      ['bravo', 'Ready', bravoPilot, 'atlas-as7-d'],
    ]);
    expect(settledBody.finances.balance).toBe(
      enrolled.record.body.finances.balance + firstReceipt.payment,
    );
    const settledPilots = new Map(
      settledBody.rosterProjection!.pilots.map((pilot) => [
        pilot.pilotId,
        pilot,
      ]),
    );
    expect(settledPilots.get(alphaPilot)).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      campaignMissions: 1,
      assignedUnitId: 'alpha',
    });
    const settledVault = vault();

    // The damaged unit stays deployable, with its repair work still open.
    restart();
    const next = soloOperationDesk(access);
    const alpha = next.units.find((row) => row.unit.unitId === 'alpha')!;
    expect(alpha).toMatchObject({
      readiness: 'Damaged',
      status: 'risky',
      condition: damage,
      limits,
    });
    expect(alpha.reasons.map((reason) => reason.code)).toEqual([
      'unit_damaged',
      'repair_queued',
    ]);
    expect(next).toMatchObject({
      operation: null,
      receipts: [firstReceipt],
      repairs: firstTickets,
    });

    // Second battle: the opening state is exactly the saved condition.
    const second = await launchSoloOperation(
      access,
      prepareSoloOperation(access, operation(next, 'redeploy')),
    );
    const secondId = second.session.id;
    expect(secondId).not.toBe(firstId);
    const deployed = second.session.units.filter(
      (unit) => unit.side === GameSide.Player,
    );
    expect(deployed.map((unit) => [unit.pilotRef, unit.unitRef])).toEqual([
      [alphaPilot, 'locust-lct-1v'],
    ]);
    expect(deployed[0].campaignCondition).toEqual({
      pilotWounds: 0,
      heat: damage.heatEnd,
      armor: damage.currentArmorPerLocation,
      structure: damage.currentStructurePerLocation,
      ammo: damage.ammoRemaining,
    });
    const live = second.session.currentState.units[deployed[0].id];
    expect({
      pilotWounds: live.pilotWounds,
      heat: live.heat,
      armor: live.armor,
      structure: live.structure,
      ammo: Object.fromEntries(
        Object.values(live.ammoState ?? {}).map((bin) => [
          bin.binId,
          bin.remainingRounds,
        ]),
      ),
      destroyedLocations: live.destroyedLocations,
    }).toEqual({
      pilotWounds: 0,
      heat: damage.heatEnd,
      armor: damage.currentArmorPerLocation,
      structure: damage.currentStructurePerLocation,
      ammo: damage.ammoRemaining,
      destroyedLocations: [],
    });

    // A concession ends the battle before any further damage.
    const conceded = commitSoloAction(
      access,
      secondId,
      second.session.events.length,
      { kind: 'Concede', side: GameSide.Player },
    );
    expect(conceded.session.currentState.status).toBe(GameStatus.Completed);
    expect(conceded.session.currentState.result?.winner).toBe(
      GameSide.Opponent,
    );
    expect(campaignOutcome(conceded).roster).toEqual([
      expect.objectContaining({
        rosterUnitId: 'alpha',
        destroyed: false,
        pilotRef: alphaPilot,
        pilotState: expect.objectContaining({ killed: false, wounds: 0 }),
      }),
    ]);

    restart();
    const beforeSecond = source();
    const secondReceipt = applySoloBattle(access, secondId);
    expect(secondReceipt).toMatchObject({
      matchId: secondId,
      result: 'defeat',
      unitIds: ['alpha'],
      pilotIds: [alphaPilot],
      repairTickets: 0,
    });
    const applied = source();
    const { body } = applied.record;
    expect(body.processedBattleIds).toEqual([firstId, secondId]);
    expect(soloHeadPosition(applied.head)).toBe(
      soloHeadPosition(beforeSecond.head) + 1,
    );
    // Carried damage is unchanged, and no repair work is added for it again.
    expect(body.unitCombatStates.alpha).toEqual({
      ...damage,
      lastCombatOutcomeId: secondId,
      lastUpdated: body.unitCombatStates.alpha.lastUpdated,
    });
    expect(body.repairQueue).toEqual(firstTickets);
    expect(body.unitCombatStates.bravo).toEqual(
      settledBody.unitCombatStates.bravo,
    );
    // Design identity and its limits stay on the same assigned copy.
    expect(body.unitMaxStates!.alpha).toEqual(limits);
    expect(
      body.rosterProjection!.units.map((unit) => [
        unit.unitId,
        unit.readiness,
        unit.pilotId,
        unit.unitRef,
      ]),
    ).toEqual([
      ['alpha', 'Damaged', alphaPilot, 'locust-lct-1v'],
      ['bravo', 'Ready', bravoPilot, 'atlas-as7-d'],
    ]);
    // Pilots: one more mission for the deployed pilot only.
    const pilots = new Map(
      body.rosterProjection!.pilots.map((pilot) => [pilot.pilotId, pilot]),
    );
    expect(pilots.get(alphaPilot)).toEqual({
      ...settledPilots.get(alphaPilot),
      campaignMissions: 2,
      xp: pilots.get(alphaPilot)!.xp,
      campaignXpEarned: pilots.get(alphaPilot)!.campaignXpEarned,
    });
    expect(pilots.get(bravoPilot)).toEqual(settledPilots.get(bravoPilot));
    expect(pilots.get(reserve.pilotId)).toEqual(
      settledPilots.get(reserve.pilotId),
    );
    const [alphaCareer, bravoCareer, reserveCareer] = vault();
    expect(alphaCareer!.battleRecords).toEqual([
      expect.objectContaining({ matchId: firstId, survived: true }),
      expect.objectContaining({ matchId: secondId, survived: true }),
    ]);
    expect(bravoCareer).toEqual(enrolledCareers.get(bravoPilot));
    expect(reserveCareer).toEqual(enrolledCareers.get(reserve.pilotId));
    expect(settledVault[0]!.battleRecords).toHaveLength(1);
    // Accounting: each settlement moves the balance by its own receipt once.
    expect(body.finances.balance).toBe(
      settledBody.finances.balance + secondReceipt.payment,
    );
    expect(
      body.finances.transactions.slice(
        0,
        settledBody.finances.transactions.length,
      ),
    ).toEqual(settledBody.finances.transactions);
    expect(
      body.rosterProjection!.missions.map((row) => row.gameSessionId),
    ).toEqual(expect.arrayContaining([firstId, secondId]));
    if (mode === 'journal')
      expect(applied.journalState?.rosterUnits.alpha.status).toBe('damaged');
    const appliedVault = vault();

    // Retrying either settlement returns its original receipt and writes nothing.
    for (const retry of [() => restart(), () => undefined]) {
      retry();
      expect(applySoloBattle(access, firstId)).toEqual(firstReceipt);
      expect(applySoloBattle(access, secondId)).toEqual(secondReceipt);
      expect(source()).toEqual(applied);
      expect(vault()).toEqual(appliedVault);
    }
    const after = soloOperationDesk(access);
    expect(after.operation).toBeNull();
    expect(after.receipts).toHaveLength(2);
    expect(after.receipts).toEqual(
      expect.arrayContaining([firstReceipt, secondReceipt]),
    );
    expect(after.repairs).toEqual(firstTickets);
    expect(
      after.units.find((row) => row.unit.unitId === 'alpha'),
    ).toMatchObject({ readiness: 'Damaged', status: 'risky' });
    return firstFinal;
  });
}, 60000);
