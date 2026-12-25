/**
 * A Solo battle against vehicles with troops inside: they start aboard, the
 * computer lets them out near the company, and the battle is settled with them.
 */
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameEventType, GameSide } from '@/types/gameplay';

import { simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, inSoloDatabase } from './soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  saveProgress,
  twoUnitCompany,
} from './soloOperationsFixture';

const { opponentRef: _, ...settings } = operationSettings;

async function fight(seed: number) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    'snapshot',
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-06-01T00:00:00.000Z', rngSeed: seed },
  );
  saveProgress(access, (body) => ({
    ...body,
    options: {
      ...body.options,
      enemyMechLances: 0,
      enemyMixedLances: 0,
      enemyVehicleLances: 1,
    },
  }));
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...settings,
    rosterUnitIds: ['alpha', 'bravo'],
    radius: 8,
    turnLimit: 20,
    commandId: 'first',
    expected: desk.head,
    offerId: desk.offers[0]!.id,
    forceId: desk.forces[0]!.id,
  });
  const { session } = await launchSoloOperation(access, review);
  const troops = session.units.filter(({ unitRef }) =>
    /^(infantry|battlearmor):/.test(unitRef),
  );
  // Nobody to look at: the battle need not be played.
  if (troops.length === 0) return undefined;
  const { events } = simulateSoloBattle(
    access,
    session.id,
    session.events.length,
  ).session;
  const receipt = applySoloBattle(access, session.id);
  return { session, troops, events, receipt, desk: soloOperationDesk(access) };
}

it('starts them inside, lets them out and settles the battle', async () => {
  await inSoloDatabase(async () => {
    const battle = await findSoloBattle({
      needs: 'a victory over troops that got off',
      firstSeed: 67,
      play: fight,
      fits: (one) =>
        one?.receipt.result === 'victory' &&
        one.events.some(({ type }) => type === GameEventType.UnitGotOff),
    });
    const { session, troops, desk } = battle!;
    for (const unit of troops) {
      const carrier = session.units.find(
        ({ id }) => id === unit.aboard?.carrierId,
      );
      expect(carrier?.side).toBe(GameSide.Opponent);
      expect(carrier?.unitRef).toMatch(/^vehicles:/);
    }
    expect(desk.operation).toBeNull();
    expect(desk.receipts).toHaveLength(1);
  });
}, 120_000);
