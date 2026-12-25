/**
 * A hosted match between two players with a platoon and a squad, or
 * ProtoMechs: both screens hold the server's battle, and a restarted server rebuilds it.
 */
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';
import {
  createWarmReconnectWire,
  type IWarmReconnectWire,
} from './warmReconnectWire.test-helpers';

const SQUAD = 'battlearmor:elemental-battle-armor-fire-[flamer]sqd5';
const PLATOON = 'infantry:clan-foot-point-laser';
const MECH = 'atlas-as7-d';

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  // A test sends a whole battle's orders at once.
  jest.spyOn(IntentRateLimiter.prototype, 'tryConsume').mockReturnValue(true);
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
});

afterEach(async () => {
  for (const { wire } of screens.values()) wire.close();
  screens.clear();
  await battle?.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

const unit = (
  unitId: string,
  unitRef: string,
  owner: 'host' | 'guest',
  q: number,
  r: number,
) => ({
  unitId,
  unitRef,
  side: owner === 'host' ? ('player' as const) : ('opponent' as const),
  ownerPlayerId: owner,
  startHex: { q, r },
});

/** Each side fields one small unit and one 'Mech; the squad starts under one. */
const DEPLOYMENT = [
  unit('squad', SQUAD, 'host', 0, 0),
  unit('mech-host', MECH, 'host', -1, 1),
  unit('platoon', PLATOON, 'guest', 1, -1),
  unit('mech-guest', MECH, 'guest', 0, 0),
];

/** ProtoMechs on both sides. */
const PROTOMECHS = [
  unit('proto-host', 'protomechs:minotaur', 'host', 0, 0),
  unit('mech-host', MECH, 'host', -1, 1),
  unit('proto-guest', 'protomechs:centaur', 'guest', 1, -1),
  unit('mech-guest', MECH, 'guest', 0, 0),
];

const TARGETS: Readonly<Record<string, readonly string[]>> = {
  squad: ['mech-guest'],
  'mech-host': ['platoon', 'mech-guest'],
  platoon: ['squad'],
  'mech-guest': ['squad', 'mech-host'],
  'proto-host': ['mech-guest'],
  'proto-guest': ['proto-host'],
};

const MELEE: Readonly<Record<string, 'leg-attack' | 'frenzy'>> = {
  squad: 'leg-attack',
  'proto-host': 'frenzy',
};

const ownerOf = (unitId: string) =>
  [...DEPLOYMENT, ...PROTOMECHS].find((entry) => entry.unitId === unitId)!
    .ownerPlayerId;

/** Pass each screen's receipt to the server, as the open socket does. */
async function acknowledge(): Promise<void> {
  for (const [playerId, { wire }] of screens) {
    const ack = wire
      .latest()
      .writes.filter((frame) => frame.kind === 'DeliveryAck')
      .at(-1);
    if (ack)
      await battle.host.handleDeliveryAck(
        playerId,
        ack.deliverySequence,
        ack.streamGeneration,
      );
  }
}

async function accepts(
  playerId: string,
  intent: IIntent['intent'],
): Promise<boolean> {
  const replies = await battle.order(playerId, intent);
  await acknowledge();
  return refusals(replies).length === 0;
}

async function attack(unitId: string): Promise<boolean> {
  const player = ownerOf(unitId);
  const melee = battle.state.phase === GamePhase.PhysicalAttack;
  const attackType = MELEE[unitId];
  // The squad gives up its fire for the legs, in the weapon phase; a
  // ProtoMech's frenzy belongs to the melee phase.
  if (melee && attackType !== 'frenzy') return false;
  for (const targetId of TARGETS[unitId].filter(
    (id) => battle.state.units[id],
  )) {
    if (
      await accepts(
        player,
        attackType && (melee || attackType === 'leg-attack')
          ? { kind: 'Physical', attackerId: unitId, targetId, attackType }
          : {
              kind: 'Attack',
              attackerId: unitId,
              targetId,
              weaponIds: ['all-weapons'],
            },
      )
    )
      return true;
  }
  return false;
}

/** The unit moves to the nearest hex it can reach to the enemy 'Mech. */
async function close(unitId: 'squad' | 'proto-host'): Promise<boolean> {
  const { [unitId]: mover, 'mech-guest': mech } = battle.state.units;
  if (hexDistance(mover.position, mech.position) === 0) return false;
  const near: { q: number; r: number }[] = [];
  for (let q = -3; q <= 3; q += 1)
    for (let r = -3; r <= 3; r += 1)
      near.push({ q: mover.position.q + q, r: mover.position.r + r });
  const reach = near.filter((to) => hexDistance(to, mover.position) <= 3);
  reach.sort(
    (a, b) => hexDistance(a, mech.position) - hexDistance(b, mech.position),
  );
  for (const to of reach) {
    // The server records a move it cannot make and leaves the unit in place.
    await accepts('host', {
      kind: 'Move',
      unitId,
      to,
      facing: 0,
      movementType: unitId === 'squad' ? 'jump' : 'run',
    });
    if (battle.activeUnitId !== unitId) return true;
  }
  return false;
}

async function step(): Promise<void> {
  const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
  if (winner) {
    const player = winner === GameSide.Player ? 'host' : 'guest';
    expect(
      await accepts(player, { kind: 'AdvancePhase', firstMover: winner }),
    ).toBe(true);
    return;
  }
  const unitId = battle.activeUnitId;
  if (unitId === null) {
    expect(await accepts('host', { kind: 'AdvancePhase' })).toBe(true);
    return;
  }
  if (
    battle.state.phase === GamePhase.Movement &&
    (unitId === 'squad' || unitId === 'proto-host') &&
    (await close(unitId))
  )
    return;
  const fires =
    battle.state.phase === GamePhase.WeaponAttack ||
    battle.state.phase === GamePhase.PhysicalAttack;
  if (fires && (await attack(unitId))) return;
  expect(await accepts(ownerOf(unitId), { kind: 'Pass', unitId })).toBe(true);
}

async function fight(
  turns: number,
  done: () => Promise<boolean> = async () => false,
): Promise<void> {
  const last = battle.state.turn + turns;
  for (let count = 0; count < 600 && battle.state.turn < last; count += 1) {
    if ((await battle.ended()) || (await done())) return;
    await step();
  }
}

const screens = new Map<
  string,
  { readonly wire: IWarmReconnectWire; readonly events: unknown[] }
>();

/** Each player opens the battle with the real client, as a new browser tab. */
async function openScreens(players = ['host', 'guest']): Promise<void> {
  for (const playerId of players) {
    screens.get(playerId)?.wire.close();
    const wire = createWarmReconnectWire(battle.host, {
      matchId: CREW_MATCH,
      playerId,
      token: `${playerId}-token`,
    });
    const events: unknown[] = [];
    wire.client.on('event', (event) => events.push(event));
    screens.set(playerId, { wire, events });
    await wire.join();
  }
}

/** Everything the player's screen holds, rebuilt as the client builds it. */
function screen(playerId: string) {
  const mirror = buildMirrorSessionGated(screens.get(playerId)!.events);
  if (mirror.kind !== 'session') throw new Error(JSON.stringify(mirror));
  return mirror.session.currentState;
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

async function recorded(type: GameEventType): Promise<readonly IGameEvent[]> {
  return (await battle.store.getEvents(CREW_MATCH)).filter(
    (event) => event.type === type,
  );
}

function expectScreensMatchServer(): void {
  const server = plain(battle.state);
  for (const player of ['host', 'guest']) {
    const mirror = plain(screen(player));
    expect(mirror.units).toEqual(server.units);
    expect(mirror.turn).toBe(server.turn);
    expect(mirror.phase).toBe(server.phase);
  }
}

it('fights a hosted match with a platoon and a squad on both screens', async () => {
  battle = await CrewBattle.open({
    versus: true,
    mapRadius: 3,
    turnLimit: 30,
    units: DEPLOYMENT,
    neverJoined: ['host', 'guest'],
  });
  await openScreens();
  const opening = plain(battle.state.units);
  expect(opening.squad.combatState?.kind).toBe('squad');
  expect(opening.platoon.combatState?.kind).toBe('platoon');

  // Until a hit gets through a trooper's armor, and the legs were attacked.
  await fight(
    20,
    async () => (await recorded(GameEventType.TrooperKilled)).length > 0,
  );

  const hit = (await recorded(GameEventType.DamageApplied)).map(
    (event) => (event.payload as { unitId: string }).unitId,
  );
  expect(hit).toEqual(expect.arrayContaining(['platoon', 'squad']));
  const legAttacks = (await recorded(GameEventType.PhysicalAttackDeclared))
    .map((event) => event.payload as { attackerId: string; attackType: string })
    .filter(({ attackType }) => attackType === 'leg-attack');
  expect(legAttacks.length).toBeGreaterThan(0);
  expectScreensMatchServer();

  const before = plain(battle.state);
  await battle.restart();
  await openScreens();
  expect(plain(battle.state.units)).toEqual(before.units);
  expectScreensMatchServer();

  // The recovered battle goes on with the same units and weapons.
  await fight(1);
  expectScreensMatchServer();
});

it('fights a hosted match with ProtoMechs on both screens', async () => {
  battle = await CrewBattle.open({
    versus: true,
    mapRadius: 3,
    turnLimit: 30,
    units: PROTOMECHS,
    neverJoined: ['host', 'guest'],
  });
  await openScreens();
  expect(battle.state.units['proto-host'].combatState?.kind).toBe('proto');

  await fight(
    10,
    async () =>
      (await recorded(GameEventType.PhysicalAttackDeclared)).length > 0,
  );
  const attackers = (
    await Promise.all(
      [GameEventType.AttackDeclared, GameEventType.PhysicalAttackDeclared].map(
        recorded,
      ),
    )
  )
    .flat()
    .map(({ payload }) => {
      const { attackerId, attackType = 'shot' } = payload as {
        attackerId: string;
        attackType?: string;
      };
      return `${attackerId} ${attackType}`;
    });
  expect(attackers).toEqual(
    expect.arrayContaining([
      'proto-host shot',
      'proto-host frenzy',
      'proto-guest shot',
    ]),
  );
  const hit = (await recorded(GameEventType.DamageApplied)).map(
    (event) => (event.payload as { unitId: string }).unitId,
  );
  expect(hit.some((id) => id.startsWith('proto'))).toBe(true);
  expectScreensMatchServer();

  const before = plain(battle.state);
  await battle.restart();
  await openScreens();
  expect(plain(battle.state.units)).toEqual(before.units);
  expectScreensMatchServer();
  await fight(1);
  expectScreensMatchServer();
});

it('lets the computer play a platoon and a squad', async () => {
  battle = await CrewBattle.open({
    versus: true,
    aiGuest: true,
    mapRadius: 3,
    units: [
      unit('mech-host', MECH, 'host', -1, 1),
      unit('squad', SQUAD, 'guest', 0, 0),
      unit('platoon', PLATOON, 'guest', 1, -1),
    ],
    neverJoined: ['host', 'guest'],
  });
  await openScreens(['host']);
  for (let count = 0; count < 100 && battle.state.turn < 5; count += 1) {
    if (await battle.ended()) break;
    const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
    const unitId = battle.activeUnitId;
    expect(
      await accepts(
        'host',
        unitId
          ? { kind: 'Pass', unitId }
          : {
              kind: 'AdvancePhase',
              ...(winner && { firstMover: winner }),
            },
      ),
    ).toBe(true);
  }
  const attackers = new Set(
    (await recorded(GameEventType.AttackDeclared)).map(
      (event) => (event.payload as { attackerId: string }).attackerId,
    ),
  );
  expect([...attackers]).toEqual(expect.arrayContaining(['platoon', 'squad']));
  // The computer finished each of its activations: the battle went on.
  expect(battle.state.turn === 5 || (await battle.ended())).toBe(true);
});
