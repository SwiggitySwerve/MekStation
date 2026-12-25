/**
 * Infantry in a vehicle in a hosted match: the orders go through the server's
 * intent handling, and both players' mirrors follow the platoon aboard and out
 * again. A battle of a campaign takes no such order.
 */
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';

import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { declareMovementIntent } from '@/lib/multiplayer/gameIntentMap';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';

import { GUEST, HOST, openHostedBattle } from './hostedBattle.test-helpers';

const APC = 'vehicles/Heavy Tracked APC';
const PLATOON = 'infantry/clan-foot-point-rifle';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const LOAD: ICargoOrder = { kind: 'load', unitIds: ['platoon'] };
const UNLOAD: ICargoOrder = { kind: 'unload', unitIds: ['platoon'] };

/** The host's APC and platoon face the guest's Atlas. */
async function battleWithApc(
  campaign?: Pick<
    Parameters<typeof openHostedBattle>[0],
    'linkage' | 'houseRules'
  >,
) {
  const battle = await openHostedBattle({
    playerUnits: [
      adapted(APC, GameSide.Player, 'apc'),
      adapted(PLATOON, GameSide.Player, 'platoon'),
    ],
    opponentUnits: [adapted(ATLAS, GameSide.Opponent, 'atlas')],
    gameUnits: [
      pilot('apc', GameSide.Player),
      pilot('platoon', GameSide.Player),
      pilot('atlas', GameSide.Opponent),
    ],
    ...campaign,
  });
  const { session, send, advanceTo, turnOf } = battle;
  /** In the next movement phase the APC drives to `to` with this order. */
  const drive = async (
    to: { readonly q: number; readonly r: number },
    cargo: ICargoOrder,
    by = HOST,
  ): Promise<void> => {
    await advanceTo(GamePhase.Movement);
    await turnOf('apc');
    const { position, facing } = session().currentState.units.apc;
    const stands = position.q === to.q && position.r === to.r;
    await send(
      by,
      declareMovementIntent(by, {
        unitId: 'apc',
        to,
        facing,
        movementType: stands ? 'stationary' : 'walk',
        cargo,
      }),
    );
  };
  const count = (type: GameEventType): number =>
    session().events.filter((event) => event.type === type).length;
  return { ...battle, drive, count };
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('carries a platoon aboard and out again to both players', async () => {
  const { host, session, advanceTo, mirrors, drive, count } =
    await battleWithApc();
  const { position } = session().currentState.units.platoon;

  // The other player has no say in it.
  await drive(position, LOAD, GUEST);
  expect(count(GameEventType.UnitBoarded)).toBe(0);

  await drive(position, LOAD);
  expect(count(GameEventType.UnitBoarded)).toBe(1);
  for (const { currentState } of mirrors()) {
    expect(currentState.passengers?.platoon.carrierId).toBe('apc');
    expect(currentState.units.platoon).toBeUndefined();
    expect(currentState.units.apc).toMatchObject({
      position,
      passengersAboard: 1,
    });
  }

  // It has no turn of its own while it rides, so the battle goes on.
  await advanceTo(GamePhase.WeaponAttack);
  await drive(position, UNLOAD);
  expect(count(GameEventType.UnitGotOff)).toBe(1);
  for (const { currentState } of mirrors()) {
    expect(currentState.passengers).toBeUndefined();
    expect(currentState.units.platoon).toMatchObject({
      position,
      destroyed: false,
    });
    expect(currentState.units.apc.passengersAboard).toBeUndefined();
    expect(currentState.units.platoon.structure).toEqual(
      session().currentState.units.platoon.structure,
    );
  }
  await host.closeMatch();
});

it.each([
  ['a campaign', 'campaign-1', null],
  ['a contract', null, 'contract-1'],
])(
  'refuses the order in a battle of %s',
  async (_name, campaignId, contractId) => {
    const { host, session, mirrors, drive, count } = await battleWithApc({
      linkage: {
        campaignId,
        contractId,
        scenarioId: null,
        encounterId: null,
      },
      houseRules: campaignId
        ? { ...STANDALONE_HOUSE_RULES, sourceRevision: 1 }
        : undefined,
    });
    await drive(session().currentState.units.platoon.position, LOAD);
    expect(count(GameEventType.UnitBoarded)).toBe(0);
    expect(count(GameEventType.MovementInvalid)).toBe(1);
    for (const { currentState } of mirrors())
      expect(currentState.units.platoon).toBeDefined();
    await host.closeMatch();
  },
);
