/**
 * A Solo company of a platoon and a battle armor squad: the real engine kills
 * some of the troopers, the survivors open the next battle with the armor they
 * have left, and replacements are bought between the two. A platoon without
 * survivors is lost.
 *
 * The campaign date is pinned at enrollment, and the seed is the first whose
 * battle ends as the test needs.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { recoverSoloCampaign } from '@/lib/campaign/authority/soloRecovery';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameSide } from '@/types/gameplay';

import { simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, inSoloDatabase, restart } from './soloFixture';
import {
  enrollSeededCompany,
  expectSameSoloPlay,
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

const PLATOON = 'infantry:aa-jump-infantry-292nd-league-regulars';
const SQUAD = 'battlearmor:elemental-battle-armor-[ap-gauss]sqd5';

const { opponentRef: _, ...settings } = operationSettings;

/** The unit each case sends out alone, and the turns that leave some alive. */
const SENT = [
  // kind, unit, turn limit, first seed to try
  ['platoon', 'alpha', 3, 16],
  ['squad', 'bravo', 6, 2],
] as const;

function operation(
  desk: ISoloOperationDesk,
  commandId: string,
  unitId: string,
  turnLimit: number,
) {
  return {
    ...settings,
    turnLimit,
    commandId,
    rosterUnitIds: [unitId],
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}

function enroll(mode: SoloMode, rngSeed: number) {
  const access = freshAccess();
  const company = twoUnitCompany();
  const [alpha, bravo] = company.selectedUnits;
  enrollSeededCompany(
    access,
    mode,
    soloEnrollmentSchema.parse({
      ...company,
      selectedUnits: [
        // The wizard sends 0 for a platoon, whose file states no tons.
        { ...alpha, unitRef: PLATOON, name: 'League Regulars', tonnage: 0 },
        { ...bravo, unitRef: SQUAD, name: 'Elementals', tonnage: 5 },
      ],
    }),
    { currentDate: '2026-01-01T00:00:00.000Z', rngSeed },
  );
  return access;
}

const sum = (values: Readonly<Record<string, number>>) =>
  Object.values(values).reduce((total, value) => total + value, 0);

const row = (desk: ISoloOperationDesk, unitId: string) =>
  desk.units.find(({ unit }) => unit.unitId === unitId)!;

const troopers = (desk: ISoloOperationDesk, unitId: string) =>
  sum(row(desk, unitId).condition!.currentStructurePerLocation);

const full = (desk: ISoloOperationDesk, unitId: string) =>
  sum(row(desk, unitId).limits!.maxStructurePerLocation);

async function fight(
  mode: SoloMode,
  seed: number,
  unitId: string,
  turnLimit: number,
) {
  const access = enroll(mode, seed);
  const review = prepareSoloOperation(
    access,
    operation(soloOperationDesk(access), 'first', unitId, turnLimit),
  );
  const { session } = await launchSoloOperation(access, review);
  const final = simulateSoloBattle(access, session.id, session.events.length);
  applySoloBattle(access, session.id);
  restart();
  return { access, final, desk: soloOperationDesk(access) };
}

const someLost = (
  mode: SoloMode,
  unitId: string,
  turnLimit: number,
  firstSeed: number,
) =>
  findSoloBattle({
    needs: 'some troopers lost and some left',
    firstSeed,
    play: (seed) => fight(mode, seed, unitId, turnLimit),
    fits: ({ desk }) => {
      const left = troopers(desk, unitId);
      return left > 0 && left < full(desk, unitId) && desk.offers.length > 0;
    },
  });

it.each(SENT)(
  'carries the survivors of a %s to the next battle',
  async (kind, unitId, turnLimit, firstSeed) => {
    await expectSameSoloPlay(async (mode) => {
      const { access, final, desk } = await someLost(
        mode,
        unitId,
        turnLimit,
        firstSeed,
      );
      const { condition, status, unit } = row(desk, unitId);
      expect([status, unit.readiness]).toEqual(['risky', 'Damaged']);

      const review = prepareSoloOperation(
        access,
        operation(desk, 'second', unitId, turnLimit),
      );
      const { session } = await launchSoloOperation(access, review);
      const fielded = session.units.find(
        ({ side }) => side === GameSide.Player,
      )!;
      expect(fielded.campaignCondition).toMatchObject({
        armor: condition!.currentArmorPerLocation,
        structure: condition!.currentStructurePerLocation,
      });
      const { combatState } = session.currentState.units[fielded.id]!;
      const alive =
        combatState?.kind === 'squad'
          ? combatState.state.troopers.filter((one) => one.alive).length
          : combatState?.kind === 'platoon' &&
            combatState.state.survivingTroopers;
      expect([combatState?.kind, alive]).toEqual([
        kind,
        troopers(desk, unitId),
      ]);
      return final;
    });
  },
  60_000,
);

it.each(SENT)(
  'buys the replacements of a %s in the workshop',
  async (_kind, unitId, turnLimit, firstSeed) => {
    await expectSameSoloPlay(async (mode) => {
      const { access, final, desk } = await someLost(
        mode,
        unitId,
        turnLimit,
        firstSeed,
      );
      const offer = desk.recovery!.find(
        (quote) => quote.unitId === unitId && quote.kind === 'service',
      )!;
      expect(offer.blocked).toBeUndefined();
      expect(offer.cost).toBeGreaterThan(0);
      expect(offer.days).toBeGreaterThan(0);
      recoverSoloCampaign(access, {
        kind: 'Recover',
        quoteId: offer.id,
        expected: desk.head,
      });
      const after = soloOperationDesk(access);
      expect(troopers(after, unitId)).toBe(full(after, unitId));
      expect(row(after, unitId).condition!.destroyedLocations).toEqual([]);
      expect(row(after, unitId).unit.readiness).toBe('Ready');
      expect(after.repairs).toEqual([]);
      return final;
    });
  },
  60_000,
);

it('loses a platoon with its last trooper', async () => {
  const { desk } = await inSoloDatabase(() =>
    findSoloBattle({
      needs: 'no trooper left',
      firstSeed: 1,
      play: (seed) => fight('snapshot', seed, 'alpha', 14),
      fits: ({ desk }) => troopers(desk, 'alpha') === 0,
    }),
  );
  expect(row(desk, 'alpha')).toMatchObject({
    status: 'blocked',
    unit: { readiness: 'Destroyed' },
  });
  expect(desk.recovery!.some(({ unitId }) => unitId === 'alpha')).toBe(false);
}, 60_000);
