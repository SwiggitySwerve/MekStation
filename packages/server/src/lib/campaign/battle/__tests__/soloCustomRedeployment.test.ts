/**
 * A player builds a distinct custom BattleMech, saves it to the production
 * library and reopens it. The wizard enrolls it at that saved revision. The
 * reviewed operation launches it, the player's command is accepted and the
 * real engine finishes the battle. Settlement records the damage, heat,
 * ammunition and pilot from the final state. Its first reply is lost, and
 * the retry after a restart returns the same receipt without writing again.
 * The owner then edits the library design independently. The campaign keeps
 * its pinned copy. Skipping work, reloading only and full service each have a
 * distinct second opening. Both missions settle against the original revision.
 *
 * The campaign date is pinned at enrollment, and the seed is the first whose
 * battle damages the custom 'Mech and spends ammunition.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 * @spec openspec/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/unit-entity-model/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/pilot-system/spec.md
 */
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { recoverSoloCampaign } from '@/lib/campaign/authority/soloRecovery';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import {
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { GameSide, GameStatus } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import hunchback from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json';
import { chooseCampaignAction } from '../campaignAutomation';
import { campaignOutcome, type ICampaignBattle } from '../campaignBattle';
import {
  commitSoloAction,
  loadSoloBattle,
  simulateSoloBattle,
  stepSoloOpponent,
} from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import {
  CUSTOM_CHASSIS,
  CUSTOM_NAME,
  CUSTOM_VARIANT,
  bulwarkPayload,
  customCompany,
  editBulwark,
  expectSameCustomPlay,
  librarySnapshot,
  restartWithLibrary,
  revisionLimits,
  saveBulwark,
} from './soloCustomFixture';
import { findSoloBattle, inSoloDatabase } from './soloFixture';
import {
  damagedButDeployable,
  enrollSeededCompany,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

const settings = {
  ...operationSettings,
  radius: 4,
  turnLimit: 3,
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

const bins = (unit: {
  readonly ammoState?: Readonly<
    Record<string, { readonly binId: string; readonly remainingRounds: number }>
  >;
}) =>
  Object.fromEntries(
    Object.values(unit.ammoState ?? {}).map((bin) => [
      bin.binId,
      bin.remainingRounds,
    ]),
  );

/** The campaign record of one roster pilot. */
const career = (pilot: SerializedCampaignRosterEntry) => ({
  pilotName: pilot.pilotName,
  status: pilot.status,
  wounds: pilot.wounds,
  xp: pilot.xp,
  campaignXpEarned: pilot.campaignXpEarned,
  campaignKills: pilot.campaignKills,
  campaignMissions: pilot.campaignMissions,
  assignedUnitId: pilot.assignedUnitId,
});

const playerUnits = (battle: ICampaignBattle) =>
  battle.session.units.filter((unit) => unit.side === GameSide.Player);

/** Let the opponent act until the player owns a choice, then commit one. */
function acceptPlayerCommand(
  access: ISoloCampaignAccess,
  opening: ICampaignBattle,
): ICampaignBattle {
  let live = opening;
  for (let step = 0; step < 40; step += 1) {
    const { session } = live;
    const count = session.events.length;
    const active = campaignActivation(session);
    if (
      pendingInitiativeWinner(session) === GameSide.Opponent ||
      (active !== null &&
        session.currentState.units[active]?.side === GameSide.Opponent)
    ) {
      live = stepSoloOpponent(access, session.id, count);
      continue;
    }
    const action = chooseCampaignAction(live);
    const accepted = commitSoloAction(access, session.id, count, action);
    expect(accepted.session.events.length).toBeGreaterThan(count);
    expect(accepted.commands.length).toBeGreaterThan(live.commands.length);
    // The command is recorded: replaying it against the old head is stale.
    expect(() => commitSoloAction(access, session.id, count, action)).toThrow(
      /stale/i,
    );
    return accepted;
  }
  throw new Error('The player never owned a choice');
}

function takeOrder(
  access: ISoloCampaignAccess,
  before: ISoloOperationDesk,
  kind: 'service' | 'reload',
) {
  const offer = before.recovery!.find(
    (q) => q.unitId === 'alpha' && q.kind === kind,
  )!;
  expect(
    offer.stock.some((item) => item.partId.startsWith('ammo-') && item.buy > 0),
  ).toBe(true);
  const command = { kind: 'Recover', quoteId: offer.id, expected: before.head };
  recoverSoloCampaign(access, command);
  restartWithLibrary();
  recoverSoloCampaign(access, command);
  const after = soloOperationDesk(access);
  expect(after.balance).toBe(before.balance - offer.cost);
  expect(after.currentDate).toBe(offer.endsOn);
  expect(after.repairs).toEqual(
    kind === 'reload'
      ? before.repairs.filter((row) => row.kind !== 'ammo')
      : [],
  );
  expect(after.transactions).toHaveLength(before.transactions.length + 1);
  expect(after.pilots).toEqual(before.pilots);
  const { journalState } = readSoloSource(soloDatabase(), access);
  if (before.head.kind === 'head') {
    expect(journalState).toMatchObject({
      day: offer.days,
      balance: after.balance,
    });
  }
  return after;
}

let rngSeed: number;
beforeAll(async () => {
  const fight = async (seed: number) => {
    restartWithLibrary();
    const access = freshAccess();
    enrollSeededCompany(access, 'snapshot', customCompany(saveBulwark()), {
      currentDate: '2026-01-01T00:00:00.000Z',
      rngSeed: seed,
    });
    const review = operation(soloOperationDesk(access), 'custom-first');
    const { session } = await launchSoloOperation(
      access,
      prepareSoloOperation(access, review),
    );
    const { id, events } = session;
    return { seed, battle: simulateSoloBattle(access, id, events.length) };
  };
  const found = await inSoloDatabase(() =>
    findSoloBattle({
      needs: 'alpha damaged and deployable, its pilot fit and ammunition used',
      firstSeed: 1,
      play: fight,
      fits: ({ battle }) => {
        const [alpha] = playerUnits(battle);
        const { ammoState } = battle.session.currentState.units[alpha.id];
        return (
          damagedButDeployable(battle) &&
          sum(bins({ ammoState })) < sum(alpha.campaignCondition!.ammo)
        );
      },
    }),
  );
  rngSeed = found.seed;
}, 60000);

it.each(['carry damage', 'reload', 'service'] as const)(
  'plays two complete missions on the assigned custom revision in both storage modes (%s)',
  async (choice) => {
    await expectSameCustomPlay(async (mode) => {
      // Build and save the design in the production library, then reopen it.
      const designId = saveBulwark();
      restartWithLibrary();
      const saved = librarySnapshot(designId);
      expect(saved.record).toMatchObject({
        id: designId,
        chassis: CUSTOM_CHASSIS,
        variant: CUSTOM_VARIANT,
        tonnage: hunchback.tonnage,
        currentVersion: 1,
      });
      expect(JSON.parse(saved.record!.data)).toEqual(bulwarkPayload());
      expect(saved.revisions.map((revision) => revision?.version)).toEqual([1]);
      expect(saved.combatRefs).toEqual([designId]);
      const reopened = readServerCustomCombatDefinition(designId);
      expect(reopened).toMatchObject({ id: designId, variant: CUSTOM_VARIANT });

      // It is distinct from the stock design it started from.
      const v1 = revisionLimits(designId, 1);
      const stock = unitMaxStateFromAdapted(
        'alpha',
        adaptUnitFromData(JSON.parse(JSON.stringify(hunchback))),
      );
      expect(v1.maxArmorPerLocation).not.toEqual(stock.maxArmorPerLocation);
      expect(sum(v1.maxArmorPerLocation)).toBe(sum(stock.maxArmorPerLocation));

      // Wizard enrollment pins the saved revision for this player only.
      const access = freshAccess();
      const enrollment = customCompany(designId);
      enrollSeededCompany(access, mode, enrollment, {
        currentDate: '2026-01-01T00:00:00.000Z',
        rngSeed,
      });
      const source = () => readSoloSource(soloDatabase(), access);
      const enrolled = source();
      const owner = enrolled.ownerId;
      enrollSoloWorkspace(access, enrollment, mode);
      expect(source()).toEqual(enrolled);
      const intruder = freshAccess(access.campaignId);
      expect(() => enrollSoloWorkspace(intruder, enrollment, mode)).toThrow();
      expect(() => soloOperationDesk(intruder)).toThrow();
      expect(source()).toEqual(enrolled);

      const enrolledRoster = enrolled.record.body.rosterProjection!;
      const rosterUnit = () =>
        source().record.body.rosterProjection!.units.find(
          (unit) => unit.unitId === 'alpha',
        )!;
      expect(rosterUnit()).toMatchObject({
        unitRef: designId,
        unitSource: 'custom',
        sourceVersion: 1,
        unitName: CUSTOM_NAME,
        readiness: 'Ready',
      });
      const enrolledLimits = enrolled.record.body.unitMaxStates!.alpha;
      expect(enrolledLimits.designRevision).toEqual({
        unitRef: designId,
        version: 1,
      });
      expect(enrolledLimits.maxArmorPerLocation).toEqual(
        v1.maxArmorPerLocation,
      );
      expect(enrolledLimits.maxStructurePerLocation).toEqual(
        v1.maxStructurePerLocation,
      );
      const pinned = () => {
        const copy = readAssignedDesign(
          access.campaignId,
          rosterUnit(),
          soloDatabase(),
        );
        if (copy.kind !== 'bound') throw new Error(`Pinned copy ${copy.kind}`);
        return copy;
      };
      const copy = pinned();
      expect(copy).toMatchObject({
        unitSource: 'custom',
        design: {
          id: designId,
          chassis: CUSTOM_CHASSIS,
          variant: CUSTOM_VARIANT,
        },
      });
      expect((copy.design as { armor: unknown }).armor).toEqual(
        bulwarkPayload().armor,
      );

      const first = soloOperationDesk(access);
      const assigned = (unitId: string) =>
        first.units.find((row) => row.unit.unitId === unitId)!.unit.pilotId!;
      const alphaPilot = assigned('alpha');
      const bravoPilot = assigned('bravo');
      const reserve = first.pilots.find((pilot) => !pilot.assignedUnitId)!;
      const vault = () =>
        [alphaPilot, bravoPilot, reserve.pilotId].map((pilotId) =>
          getPilotRepository().getById(pilotId),
        );
      const enrolledVault = vault();
      const firstAlpha = first.units.find(
        (row) => row.unit.unitId === 'alpha',
      )!;
      expect(firstAlpha.readiness).toBe('Ready');
      expect(firstAlpha.condition).toBeUndefined();
      expect(firstAlpha.limits).toEqual(enrolledLimits);

      // Review and launch: the custom copy deploys with its roster pilot.
      const opening = await launchSoloOperation(
        access,
        prepareSoloOperation(access, operation(first, 'custom-first')),
      );
      const firstId = opening.session.id;
      expect(
        playerUnits(opening).map((unit) => [unit.pilotRef, unit.unitRef]),
      ).toEqual([[alphaPilot, designId]]);
      const [deployed] = playerUnits(opening);
      expect(deployed.customUnitDefinition).toBeDefined();
      const pilotRecord = enrolledVault[0]!;
      expect(deployed).toMatchObject({
        gunnery: pilotRecord.skills.gunnery,
        piloting: pilotRecord.skills.piloting,
      });
      const fresh = deployed.campaignCondition!;
      expect(fresh).toMatchObject({ pilotWounds: 0, heat: 0 });
      expect(fresh.armor).toEqual(v1.maxArmorPerLocation);
      expect(fresh.structure).toEqual(v1.maxStructurePerLocation);
      expect(fresh.ammo).toEqual(v1.maxAmmoPerBin);

      // Reload mid-battle, then the player's command is accepted.
      restartWithLibrary();
      expect(loadSoloBattle(access, firstId)).toEqual(opening);
      const commanded = acceptPlayerCommand(access, opening);
      const firstFinal = simulateSoloBattle(
        access,
        firstId,
        commanded.session.events.length,
      );
      expect(firstFinal.session.currentState.status).toBe(GameStatus.Completed);
      const outcome = campaignOutcome(firstFinal);
      expect(outcome.roster).toEqual([
        expect.objectContaining({
          rosterUnitId: 'alpha',
          unitRef: designId,
          unitSource: 'custom',
          destroyed: false,
          pilotRef: alphaPilot,
          pilotState: expect.objectContaining({ killed: false }),
        }),
      ]);
      const finalLive = firstFinal.session.currentState.units[deployed.id];
      expect(librarySnapshot(designId)).toEqual(saved);

      // Settlement: the first reply is lost; the retry after a restart
      // returns the same receipt and writes nothing more.
      restartWithLibrary();
      const lostReply = applySoloBattle(access, firstId);
      restartWithLibrary();
      const settled = source();
      const firstReceipt = applySoloBattle(access, firstId);
      expect(firstReceipt).toEqual(lostReply);
      expect(source()).toEqual(settled);
      expect(() => applySoloBattle(intruder, firstId)).toThrow();
      expect(source()).toEqual(settled);
      expect(firstReceipt).toMatchObject({
        matchId: firstId,
        unitIds: ['alpha'],
        pilotIds: [alphaPilot],
      });
      expect(firstReceipt.repairTickets).toBeGreaterThan(0);
      expect(settled.ownerId).toBe(owner);

      const body = settled.record.body;
      expect(body.processedBattleIds).toEqual([firstId]);
      const damage = body.unitCombatStates.alpha;
      const limits = body.unitMaxStates!.alpha;
      expect(damage).toMatchObject({
        unitId: 'alpha',
        combatReady: true,
        destroyedLocations: [],
        destroyedComponents: [],
        lastCombatOutcomeId: firstId,
      });
      // Damage, heat and ammunition are the battle's final state.
      expect(finalLive.armor).toMatchObject(damage.currentArmorPerLocation);
      expect(finalLive.structure).toMatchObject(
        damage.currentStructurePerLocation,
      );
      expect(damage.heatEnd).toBe(finalLive.heat);
      expect(damage.ammoRemaining).toEqual(bins(finalLive));
      expect(
        sum(damage.currentArmorPerLocation) +
          sum(damage.currentStructurePerLocation),
      ).toBeLessThan(
        sum(limits.maxArmorPerLocation) + sum(limits.maxStructurePerLocation),
      );
      expect(sum(damage.ammoRemaining)).toBeLessThan(sum(limits.maxAmmoPerBin));
      // The limits stay on the pinned revision and its campaign copy.
      expect(limits.maxArmorPerLocation).toEqual(v1.maxArmorPerLocation);
      expect(limits.maxStructurePerLocation).toEqual(
        v1.maxStructurePerLocation,
      );
      expect(limits.maxAmmoPerBin).toEqual(v1.maxAmmoPerBin);
      expect(limits.designRevision).toEqual({ unitRef: designId, version: 1 });
      expect(limits.assignedCopy).toEqual({
        unitRef: designId,
        unitSource: 'custom',
        sourceVersion: 1,
        digest: copy.digest,
      });
      expect(body.repairQueue).toHaveLength(firstReceipt.repairTickets);
      const [alphaRow, bravoRow] = body.rosterProjection!.units;
      expect(alphaRow).toEqual({
        ...enrolledRoster.units[0],
        readiness: 'Damaged',
      });
      expect(bravoRow).toEqual(enrolledRoster.units[1]);
      expect(body.finances.balance).toBe(
        enrolled.record.body.finances.balance + firstReceipt.payment,
      );
      // Pilot: one mission and the battle's wounds for the deployed pilot only.
      const settledPilots = new Map(
        body.rosterProjection!.pilots.map((pilot) => [pilot.pilotId, pilot]),
      );
      const enrolledPilots = new Map(
        enrolledRoster.pilots.map((pilot) => [pilot.pilotId, pilot]),
      );
      const alphaSettled = settledPilots.get(alphaPilot)!;
      expect(alphaSettled).toMatchObject({
        pilotName: enrolledPilots.get(alphaPilot)!.pilotName,
        status: CampaignPilotStatus.Active,
        wounds: outcome.roster[0].pilotState.wounds,
        campaignMissions: 1,
        assignedUnitId: 'alpha',
      });
      for (const pilotId of [bravoPilot, reserve.pilotId])
        expect(career(settledPilots.get(pilotId)!)).toEqual(
          career(enrolledPilots.get(pilotId)!),
        );
      const [alphaCareer, bravoCareer, reserveCareer] = vault();
      expect(alphaCareer).toMatchObject({
        id: alphaPilot,
        name: pilotRecord.name,
        skills: pilotRecord.skills,
      });
      expect(alphaCareer!.battleRecords).toEqual([
        expect.objectContaining({ matchId: firstId, survived: true }),
      ]);
      expect(bravoCareer).toEqual(enrolledVault[1]);
      expect(reserveCareer).toEqual(enrolledVault[2]);
      expect(librarySnapshot(designId)).toEqual(saved);

      // Reload: the desk shows the saved condition on the pinned copy.
      restartWithLibrary();
      const next = soloOperationDesk(access);
      const nextAlpha = next.units.find((row) => row.unit.unitId === 'alpha')!;
      expect(nextAlpha).toMatchObject({
        readiness: 'Damaged',
        status: 'risky',
      });
      expect(nextAlpha.condition).toEqual(damage);
      expect(nextAlpha.limits).toEqual(limits);
      expect(next.operation).toBeNull();
      expect(next.receipts).toEqual([firstReceipt]);

      // The owner edits the library design independently.
      editBulwark(designId);
      const edited = librarySnapshot(designId);
      expect(edited.record).toMatchObject({ id: designId, currentVersion: 2 });
      expect(JSON.parse(edited.record!.data)).toEqual(bulwarkPayload(8));
      expect(edited.revisions.map((revision) => revision?.version)).toEqual([
        1, 2,
      ]);
      expect(edited.revisions[0]).toEqual(saved.revisions[0]);
      expect(readServerCustomCombatDefinitionVersion(designId, 1)).toEqual(
        reopened,
      );
      const v2 = revisionLimits(designId, 2);
      expect(v2.maxArmorPerLocation).not.toEqual(v1.maxArmorPerLocation);

      // The campaign is unaffected: same desk, same pinned bytes and digest.
      restartWithLibrary();
      expect(soloOperationDesk(access)).toEqual(next);
      expect(source()).toEqual(settled);
      const kept = pinned();
      expect(kept.digest).toBe(copy.digest);
      expect(kept.design).toEqual(copy.design);

      // Reload buys rounds for the depleted bin without paying for armor.
      expect(next.repairs.filter((row) => row.kind === 'ammo')).toHaveLength(1);
      expect(next.repairs.some((row) => row.kind === 'armor')).toBe(true);
      const restore = choice === 'service';
      const beforeSecond =
        choice === 'carry damage' ? next : takeOrder(access, next, choice);
      expect(
        beforeSecond.units.find((row) => row.unit.unitId === 'alpha')!.limits,
      ).toEqual(limits);
      expect(librarySnapshot(designId)).toEqual(edited);
      const expectedOpening = {
        pilotWounds: alphaSettled.wounds,
        heat: choice === 'carry damage' ? damage.heatEnd : 0,
        armor: restore
          ? v1.maxArmorPerLocation
          : damage.currentArmorPerLocation,
        structure: restore
          ? v1.maxStructurePerLocation
          : damage.currentStructurePerLocation,
        ammo:
          choice === 'carry damage' ? damage.ammoRemaining : v1.maxAmmoPerBin,
      };
      // Second mission: the opening is exactly the saved condition on revision 1.
      const second = await launchSoloOperation(
        access,
        prepareSoloOperation(access, operation(beforeSecond, 'custom-second')),
      );
      const secondId = second.session.id;
      expect(secondId).not.toBe(firstId);
      expect(
        playerUnits(second).map((unit) => [unit.pilotRef, unit.unitRef]),
      ).toEqual([[alphaPilot, designId]]);
      const [redeployed] = playerUnits(second);
      expect(redeployed.customUnitDefinition).toEqual(
        deployed.customUnitDefinition,
      );
      expect(redeployed.campaignCondition).toEqual(expectedOpening);
      const live = second.session.currentState.units[redeployed.id];
      expect({
        pilotWounds: live.pilotWounds,
        heat: live.heat,
        armor: live.armor,
        structure: live.structure,
        ammo: bins(live),
        destroyedLocations: live.destroyedLocations,
      }).toEqual({
        ...expectedOpening,
        destroyedLocations: [],
      });
      expect(soloOperationDesk(access).operation).toMatchObject({
        kind: 'playing',
        matchId: secondId,
      });
      const finish = simulateSoloBattle(
        access,
        secondId,
        second.session.events.length,
      );
      expect(finish.session.currentState.status).toBe(GameStatus.Completed);
      const secondReceipt = applySoloBattle(access, secondId);
      restartWithLibrary();
      const final = soloOperationDesk(access);
      expect(final.operation).toBeNull();
      expect(final.missions.map((m) => m.gameSessionId)).toEqual([
        firstId,
        secondId,
      ]);
      expect(final.balance).toBe(beforeSecond.balance + secondReceipt.payment);
      expect(
        final.pilots.find((p) => p.pilotId === alphaPilot)?.campaignMissions,
      ).toBe(2);
      const last = final.units.find((row) => row.unit.unitId === 'alpha')!;
      expect(last.limits).toEqual(limits);
      const secondLive = finish.session.currentState.units[redeployed.id];
      expect(last.condition).toMatchObject({
        lastCombatOutcomeId: secondId,
        heatEnd: secondLive.heat,
        ammoRemaining: bins(secondLive),
      });
      expect(secondLive.armor).toMatchObject(
        last.condition!.currentArmorPerLocation,
      );
      expect(secondLive.structure).toMatchObject(
        last.condition!.currentStructurePerLocation,
      );
      expect(source().record.body.processedBattleIds).toEqual([
        firstId,
        secondId,
      ]);
      expect(applySoloBattle(access, firstId)).toEqual(firstReceipt);
      expect(applySoloBattle(access, secondId)).toEqual(secondReceipt);
      expect(soloOperationDesk(access)).toEqual(final);
      expect(source().ownerId).toBe(owner);
      expect(librarySnapshot(designId)).toEqual(edited);
      return { battle: firstFinal, designId };
    });
  },
  90000,
);
