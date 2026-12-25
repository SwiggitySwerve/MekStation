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
  setting: Pick<
    Parameters<typeof openHostedBattle>[0],
    'linkage' | 'houseRules' | 'withAlly'
  > = {},
) {
  const battle = await openHostedBattle({
    playerUnits: [
      adapted(APC, GameSide.Player, 'apc'),
      adapted(PLATOON, GameSide.Player, 'platoon'),
      ...(setting.withAlly ? [adapted(PLATOON, GameSide.Player, 'own')] : []),
    ],
    opponentUnits: [adapted(ATLAS, GameSide.Opponent, 'atlas')],
    gameUnits: [
      pilot('apc', GameSide.Player),
      pilot('platoon', GameSide.Player),
      ...(setting.withAlly ? [pilot('own', GameSide.Player)] : []),
      pilot('atlas', GameSide.Opponent),
    ],
    ...setting,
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
        movementType: stands ? 'stationary' : 'run',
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

it("takes the player's own platoon aboard, never a teammate's", async () => {
  // The seats of a side take turns: APC and second platoon are the host's.
  const { host, session, drive, count } = await battleWithApc({
    withAlly: true,
  });
  const { platoon, own } = session().currentState.units;
  await drive(platoon.position, LOAD);
  expect(count(GameEventType.UnitBoarded)).toBe(0);
  await drive(own.position, { kind: 'load', unitIds: ['own', 'platoon'] });
  await drive(own.position, { kind: 'load', unitIds: ['nobody'] });
  expect(count(GameEventType.UnitBoarded)).toBe(0);
  expect(count(GameEventType.MovementInvalid)).toBe(0);

  await drive(own.position, { kind: 'load', unitIds: ['own'] });
  expect(session().currentState.passengers?.own.carrierId).toBe('apc');
  await host.closeMatch();
});

it("takes a teammate's platoon aboard for the host who stands in for them", async () => {
  const { host, session, turnOf, advanceTo, drive, hostStandsInForAlly } =
    await battleWithApc({ withAlly: true });
  const { position } = session().currentState.units.platoon;
  await advanceTo(GamePhase.Movement);
  await turnOf('apc');
  await hostStandsInForAlly();

  await drive(position, LOAD);
  expect(session().currentState.passengers?.platoon.carrierId).toBe('apc');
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
