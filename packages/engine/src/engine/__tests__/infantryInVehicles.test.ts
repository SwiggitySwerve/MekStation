/** Platoons and squads get on and off vehicles (MegaMek 48fcb2f64). */
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { getPhaseActivationOrder } from '@/utils/gameplay/gameSessionActivation';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { expectReloads } from './expectReloads';

const APC = 'vehicles/Heavy Tracked APC';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

const LOAD: ICargoOrder = { kind: 'load', unitIds: ['friend'] };
const UNLOAD: ICargoOrder = { kind: 'unload', unitIds: ['friend'] };

const session = ({ session: battle }: ICatalogBattle): IGameSession =>
  battle.getSession();
const state = (battle: ICatalogBattle) => session(battle).currentState;

function toMovement(battle: ICatalogBattle): void {
  do battle.session.advancePhase();
  while (state(battle).phase !== GamePhase.Movement);
}

/** An APC (`attacker`) and a platoon (`friend`) in a movement phase. */
function apcAndPlatoon(
  setting: ICatalogBattleSetting = {},
  carrier = APC,
): ICatalogBattle {
  const battle = catalogBattle(carrier, 10, undefined, [], {
    friend: PLATOON,
    ...setting,
  });
  toMovement(battle);
  return battle;
}

/** Orders a move of the carrier, and returns what it recorded. */
function move(
  battle: ICatalogBattle,
  cargo?: ICargoOrder,
  to: IHexCoordinate = state(battle).units.attacker.position,
  movementType = MovementType.Walk,
) {
  const from = session(battle).events.length;
  battle.session.applyMovement(
    'attacker',
    to,
    state(battle).units.attacker.facing,
    movementType,
    undefined,
    undefined,
    { cargo },
  );
  return session(battle).events.slice(from);
}

type Moved = ReturnType<typeof move>;

const refusal = (events: Moved) =>
  events
    .filter(({ type }) => type === GameEventType.MovementInvalid)
    .map(({ payload }) => (payload as { details?: string }).details);

const declared = (events: Moved) =>
  events.find(({ type }) => type === GameEventType.MovementDeclared)
    ?.payload as { mpUsed: number; movementType: MovementType };

function loaded(setting?: ICatalogBattleSetting): ICatalogBattle {
  const battle = apcAndPlatoon(setting);
  move(battle, LOAD, state(battle).units.friend.position);
  expect(state(battle).passengers?.friend).toBeDefined();
  return battle;
}

it('drives to a platoon and takes it aboard for 1 MP more', () => {
  const battle = apcAndPlatoon();
  const empty = apcAndPlatoon();
  const { position } = state(battle).units.friend;
  const drive = declared(move(battle, LOAD, position));
  expect(drive.mpUsed).toBe(
    declared(move(empty, undefined, position)).mpUsed + 1,
  );
  expect(state(battle).units.friend).toBeUndefined();
  expect(state(battle).passengers?.friend).toMatchObject({
    carrierId: 'attacker',
    room: 0,
  });
  // The platoon has no move of its own any more.
  expect(getPhaseActivationOrder(session(battle))).not.toContain('friend');
  expectReloads(session(battle));
});

it('lets the platoon off without a drive, and the platoon sits out the turn', () => {
  const battle = loaded();
  toMovement(battle);
  const events = move(battle, UNLOAD);
  expect(refusal(events)).toEqual([]);
  expect(declared(events)).toMatchObject({
    mpUsed: 0,
    movementType: MovementType.Walk,
  });
  const { attacker, friend } = state(battle).units;
  expect(friend.position).toEqual(attacker.position);
  expect(friend.facing).toBe(attacker.facing);
  expect(getPhaseActivationOrder(session(battle))).not.toContain('friend');
  battle.session.advancePhase();
  expect(getPhaseActivationOrder(session(battle))).not.toContain('friend');
  toMovement(battle);
  expect(getPhaseActivationOrder(session(battle))).toContain('friend');
  expectReloads(session(battle));
});

it('refuses a platoon elsewhere, and one that has moved', () => {
  const battle = apcAndPlatoon();
  expect(refusal(move(battle, LOAD))).toEqual([
    'That unit is not where the vehicle is',
  ]);
  const { position, facing } = state(battle).units.friend;
  const next = { q: position.q, r: position.r - 1 };
  battle.session.applyMovement('friend', next, facing, MovementType.Walk);
  expect(state(battle).units.friend.position).toEqual(next);
  expect(refusal(move(battle, LOAD, next))).toEqual([
    'That unit has moved this turn',
  ]);
});

it('refuses a vehicle without room, an enemy platoon and a campaign battle', () => {
  const tank = apcAndPlatoon({}, 'vehicles/Manticore Heavy Tank');
  expect(refusal(move(tank, LOAD))).toEqual(['This unit carries no infantry']);

  const foe = apcAndPlatoon({ friend: undefined, foe: PLATOON });
  expect(refusal(move(foe, { kind: 'load', unitIds: ['foe'] }))).toEqual([
    'Only its own side rides in it',
  ]);

  const campaign = apcAndPlatoon();
  const held = campaign.session as unknown as { session: IGameSession };
  held.session = {
    ...held.session,
    config: { ...held.session.config, contractId: 'contract' },
  };
  const { position } = state(campaign).units.friend;
  expect(refusal(move(campaign, LOAD, position))).toEqual([
    'Infantry cannot ride in vehicles in campaign battles yet',
  ]);
});

it('lets nobody off into water a platoon on foot cannot stand in', () => {
  const at = state(apcAndPlatoon()).units.friend.position;
  const hill = { q: at.q, r: at.r };
  const battle = loaded();
  toMovement(battle);
  const context = battle.session as unknown as {
    grid: { hexes: Map<string, { terrain: string }> };
  };
  const key = `${hill.q},${hill.r}`;
  const hex = context.grid.hexes.get(key);
  if (!hex) throw new Error('No hex');
  context.grid.hexes.set(key, { ...hex, terrain: 'water' });
  expect(refusal(move(battle, UNLOAD))).toEqual([
    'That unit cannot stand in this hex',
  ]);
  expect(state(battle).passengers?.friend).toBeDefined();
});

/** Changes a unit where it stands, as a hit or a loss would have. */
function change(battle: ICatalogBattle, id: string, to: object): void {
  const held = battle.session as unknown as { session: IGameSession };
  const { currentState } = held.session;
  const unit = currentState.units[id];
  const units = { ...currentState.units, [id]: { ...unit, ...to } };
  const changed = { ...currentState, units };
  stampFoldRevision(changed, held.session.events);
  held.session = { ...held.session, currentState: changed };
}

it('lets the platoon off a vehicle that cannot drive, and takes none aboard', () => {
  const battle = loaded();
  toMovement(battle);
  const immobilized = () => {
    const { combatState } = state(battle).units.attacker;
    if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
    const motive = { ...combatState.state.motive, immobilized: true };
    return {
      combatState: { ...combatState, state: { ...combatState.state, motive } },
    };
  };
  change(battle, 'attacker', immobilized());
  expect(refusal(move(battle, UNLOAD))).toEqual([]);
  expect(state(battle).units.friend).toBeDefined();
  toMovement(battle);
  change(battle, 'attacker', immobilized());
  expect(refusal(move(battle, LOAD))).toEqual([
    'Loading takes 1 MP more than the drive leaves',
  ]);
});

it('takes no more than its tons of living troopers', () => {
  // One ton of room, and a squad of five that weighs five.
  const full = catalogBattle(
    'vehicles/Armored Personnel Carrier (Tracked SRM)',
    10,
    undefined,
    [],
    { friend: 'battlearmor/Elemental Battle Armor [Laser](Sqd5)' },
  );
  toMovement(full);
  expect(refusal(move(full, LOAD, state(full).units.friend.position))).toEqual([
    'There is no room for that unit',
  ]);
  const battle = apcAndPlatoon();
  const { position } = state(battle).units.friend;
  const platoon = state(battle).units.friend;
  if (platoon.combatState?.kind !== 'platoon') throw new Error('No platoon');
  const survivingTroopers = platoon.combatState.state.survivingTroopers - 10;
  change(battle, 'friend', {
    combatState: {
      ...platoon.combatState,
      state: { ...platoon.combatState.state, survivingTroopers },
    },
  });
  move(battle, LOAD, position);
  expect(state(battle).passengers?.friend.space).toBe(
    Math.ceil(survivingTroopers * 0.1 * 2) / 2,
  );
});

it('counts loading without a drive as a walk', () => {
  const battle = loaded();
  toMovement(battle);
  move(battle, UNLOAD);
  toMovement(battle);
  const events = move(battle, LOAD, undefined, MovementType.Stationary);
  expect(refusal(events)).toEqual([]);
  expect(declared(events)).toMatchObject({
    mpUsed: 1,
    movementType: MovementType.Walk,
  });
  expect(state(battle).passengers?.friend).toBeDefined();
});
