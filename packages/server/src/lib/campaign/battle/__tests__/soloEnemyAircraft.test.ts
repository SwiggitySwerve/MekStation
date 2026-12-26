/**
 * A Solo battle against fighters: the contract's terms warn of them, the server
 * fields them, and the real engine fights and settles the battle.
 */
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameSide } from '@/types/gameplay';
import { ENEMY_AIR_SUPPORT } from '@/utils/gameplay/aerospace/airSupportId';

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

const { opponentRef: chosen, ...matched } = operationSettings;

async function launchFirst(
  seed: number,
  enemyAirSupport: number | undefined,
  opponentRef?: string,
) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    'snapshot',
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-06-01T00:00:00.000Z', rngSeed: seed },
  );
  saveProgress(access, (body) => ({
    ...body,
    options: { ...body.options, enemyAirSupport },
  }));
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...matched,
    ...(opponentRef && { opponentRef }),
    rosterUnitIds: ['alpha', 'bravo'],
    radius: 8,
    turnLimit: 20,
    commandId: 'first',
    expected: desk.head,
    offerId: desk.offers[0]!.id,
    forceId: desk.forces[0]!.id,
  });
  const { operation } = soloOperationDesk(access);
  const { session } = await launchSoloOperation(access, review);
  return {
    access,
    session,
    offered: desk.offers.map(({ airSupport }) => airSupport),
    reviewed: operation?.kind === 'review' && operation.offer.airSupport,
    rules: session.config.optionalRules ?? [],
    fighters: session.units.filter(
      ({ side, unitRef }) =>
        side === GameSide.Opponent && unitRef.startsWith('aerospace:'),
    ),
  };
}

it('warns of fighters, flies them and settles the battle', async () => {
  await inSoloDatabase(async () => {
    const { battle, desk } = await findSoloBattle({
      needs: 'a victory over an enemy with a fighter shot down',
      firstSeed: 143,
      play: async (seed) => {
        const battle = await launchFirst(seed, 100);
        const { access, session } = battle;
        const played = simulateSoloBattle(
          access,
          session.id,
          session.events.length,
        );
        const receipt = applySoloBattle(access, session.id);
        const { units } = played.session.currentState;
        const down = battle.fighters.filter(({ id }) => units[id]!.destroyed);
        return { battle, receipt, down, desk: soloOperationDesk(access) };
      },
      fits: ({ receipt, down }) =>
        receipt.result === 'victory' && down.length > 0,
    });
    expect(battle.offered).toEqual(battle.offered.map(() => true));
    expect(battle.reviewed).toBe(true);
    expect(battle.rules).toEqual([ENEMY_AIR_SUPPORT]);
    expect(battle.fighters.length).toBeGreaterThan(0);
    expect(desk.operation).toBeNull();
    expect(desk.receipts).toHaveLength(1);
  });
}, 120_000);

it.each([
  ['the option is off', 0, undefined],
  ['a campaign has no such option', undefined, undefined],
  ['the player chose the enemy', 100, chosen],
])('brings none when %s', async (_, enemyAirSupport, opponentRef) => {
  await inSoloDatabase(async () => {
    const battle = await launchFirst(1, enemyAirSupport, opponentRef);
    expect(battle.fighters).toEqual([]);
    expect(battle.reviewed).toBe(false);
    expect(battle.rules).toEqual([]);
  });
});
