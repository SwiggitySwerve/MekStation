/**
 * A hosted match without fog in which both players make ghost targets: each
 * learns whom the other chose only from the roll, and still knows whose turn
 * it is.
 */
import type { IEquipmentSwitchedPayload, IGameEvent } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { CrewBattle, refusals } from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

/** Its command console makes ghost targets without a mode of its own. */
const CONSOLE = 'atlas-as7-d-dc';
const PLAYERS = ['host', 'guest', 'gm'] as const;

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(async () => {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
  battle = await CrewBattle.open({
    versus: true,
    separateGm: true,
    meta: (meta) => ({
      ...meta,
      // A game master who plays no side needs a match without seats.
      seats: undefined,
      config: { ...meta.config!, optionalRules: ['ghost_targets'] },
      unitBootstrap: meta.unitBootstrap?.map((unit) => ({
        ...unit,
        unitRef: CONSOLE,
      })),
    }),
  });
  // Each step comes a while after the last, inside the server's rate limit.
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => (clock += 1_000));
});

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/** The battle as the frames sent to this player's screen tell it. */
function screen(playerId: string) {
  const events = battle.sockets.get(playerId)!.frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { ...(frame.event as IGameEvent), sequence: frame.deliverySequence },
      ];
    return frame.kind === 'ReplayChunk'
      ? frame.events.map((event, index) => ({
          ...(event as IGameEvent),
          sequence: frame.deliverySequences?.[index],
        }))
      : [];
  });
  return buildMirrorSession(events)!;
}

const of = (playerId: string, type: GameEventType) =>
  screen(playerId).events.filter((event) => event.type === type);

const ordersOn = (playerId: string) =>
  of(playerId, GameEventType.EquipmentSwitched).map(
    ({ payload }) => (payload as IEquipmentSwitchedPayload).weaponId,
  );

function expectSameTurn(): void {
  for (const playerId of PLAYERS)
    expect([playerId, getActivePhaseUnitId(screen(playerId))]).toEqual([
      playerId,
      battle.activeUnitId,
    ]);
}

async function toWeaponPhase(): Promise<void> {
  while (battle.state.phase !== GamePhase.WeaponAttack) {
    const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
    if (winner)
      await battle.order(winner === GameSide.Player ? 'host' : 'guest', {
        kind: 'AdvancePhase',
        firstMover: GameSide.Player,
      });
    else await battle.nextPhase('host');
  }
}

/** `playerId` names its own unit with the console, or nobody. */
const choose = async (playerId: 'host' | 'guest', named: boolean) =>
  expect(
    refusals(
      await battle.order(playerId, {
        kind: 'SwitchEquipment',
        unitId: `unit-${playerId}`,
        on: true,
        weaponId: `ghost:console:${named ? `unit-${playerId}` : ''}`,
      }),
    ),
  ).toEqual([]);

it('keeps a named ghost target from the other player until the roll', async () => {
  await toWeaponPhase();
  expect(battle.activeUnitId).toBe('unit-host');
  expectSameTurn();

  await choose('host', true);
  const named = ['ghost:console:unit-host'];
  const secret = ['ghost:console:?'];
  expect(ordersOn('host')).toEqual(named);
  expect(ordersOn('gm')).toEqual(named);
  expect(ordersOn('guest')).toEqual(secret);
  expect(
    screen('guest').currentState.units['unit-host'].ghostTargetOrders,
  ).toEqual({ console: null });
  expect(battle.activeUnitId).toBe('unit-guest');
  expectSameTurn();
  // The same for a screen that comes back.
  await battle.drop('guest');
  await battle.join('guest');
  expect(ordersOn('guest')).toContain(secret[0]);
  expect(ordersOn('guest')).not.toContain(named[0]);
  expectSameTurn();

  // Nor does the first learn that the second goes without one.
  await choose('guest', false);
  expect(ordersOn('host')).toEqual([...named, ...secret]);
  expectSameTurn();
  for (const playerId of PLAYERS)
    expect(of(playerId, GameEventType.GhostTargetRolled)).toMatchObject([
      { payload: { unitId: 'unit-host', targetId: 'unit-host' } },
    ]);
});
