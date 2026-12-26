/** The + marks on the movement map against the number a shot at the unit
 * really uses after it moved there, for each kind of unit. */
import type {
  IAttackDeclaredPayload,
  IHexCoordinate,
  IMovementRangeHex,
} from '@/types/gameplay';

import {
  buildMovementBands,
  resolveMovementBandMode,
} from '@/lib/battle-session/planning/movementBands';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { deriveReachableHexes } from '@/utils/gameplay/movement';

import { catalogBattle, catalogUnitFiles } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Hexes between the two; within the reach of long-range missiles. */
const GAP = 13;
const unitFile = (family: string, name: RegExp) =>
  catalogUnitFiles(family).find((file) => name.test(file))!;

/** When the mover left the ground, if it did. */
type Climbed = 'now' | 'last turn' | undefined;

/** The Atlas against a mover in its Movement phase. */
function moving(file: string, climbed: Climbed) {
  const battle = catalogBattle(ATLAS, GAP, file);
  const { session, target } = battle;
  const toMovement = () => {
    do session.advancePhase();
    while (session.getState().phase !== GamePhase.Movement);
  };
  toMovement();
  if (climbed)
    session.applyRuntimeMovementState(target.id, {
      source: 'altitude_control_action',
      vehicleAltitude: 1,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
  if (climbed === 'last turn') {
    session.passActivation(target.id);
    toMovement();
  }
  const unit = session.getState().units[target.id];
  // The cheapest way to a hex comes last and wins, as on the map.
  const range = [MovementType.Jump, MovementType.Run, MovementType.Walk]
    .flatMap((type) =>
      deriveReachableHexes(
        unit,
        type,
        session.getGrid(),
        session.getMovementCapability(target.id)!,
      ),
    )
    .filter(({ reachable }) => reachable);
  return { battle, unit, range };
}

/** What the shot at the mover adds for its movement. */
function shotAt(
  file: string,
  climbed: Climbed,
  move: IMovementRangeHex | undefined,
): number {
  const { battle, unit } = moving(file, climbed);
  if (move)
    battle.session.applyMovement(
      unit.id,
      move.hex,
      unit.facing,
      move.movementType,
    );
  const now = battle.session.getState().units[unit.id].position;
  expect(now).toEqual(move?.hex ?? unit.position);
  battle.nextWeaponPhase();
  const shot = battle
    .fire(
      [battle.attacker.weapons!.find(({ name }) => /LRM/.test(name))!.id],
      [1, 1],
    )
    .events.find(({ type }) => type === GameEventType.AttackDeclared);
  return (
    (shot?.payload as IAttackDeclaredPayload).modifiers.find(
      ({ name }) => name === 'Target Movement (TMM)',
    )?.value ?? 0
  );
}

const kinds: readonly { name: string; file: string; climbed?: Climbed }[] = [
  { name: '’Mech', file: unitFile('battlemechs', /Griffin GRF-1N$/) },
  { name: 'tank', file: unitFile('vehicles', /Manticore Heavy Tank$/) },
  { name: 'hovercraft', file: unitFile('vehicles', /Hover/i) },
  { name: 'infantry', file: unitFile('infantry', /foot/i) },
  { name: 'battle armor', file: unitFile('battlearmor', /Elemental/i) },
  { name: 'ProtoMech', file: catalogUnitFiles('protomechs')[0] },
  // Once in the air it moves by its altitude orders, without a map of hexes.
  { name: 'VTOL that takes off', file: unitFile('vehicles', /VTOL/i) },
  { name: 'WiGE on the ground', file: unitFile('vehicles', /WiGE$/i) },
  {
    name: 'WiGE that takes off',
    file: unitFile('vehicles', /WiGE$/i),
    climbed: 'now',
  },
  // It lands again where it flies fewer than five hexes.
  {
    name: 'WiGE in flight',
    file: unitFile('vehicles', /WiGE$/i),
    climbed: 'last turn',
  },
];

it.each(kinds)('marks the evasion of a $name', ({ file, climbed }) => {
  const { unit, range } = moving(file, climbed);
  const cells = buildMovementBands(range, unit.position, unit);
  const away = (hex: IHexCoordinate) => hexDistance(unit.position, hex);
  // One hex of each way to move and each distance, and staying.
  const tried = new Set<string>();
  for (const { hex, mode, movement, evasion } of cells) {
    const distance = away(hex);
    if (distance > 0 && !movement) continue;
    // Straight ahead, where every unit gets without turning.
    if (hex.q !== unit.position.q || hex.r < unit.position.r) continue;
    if (distance >= GAP) continue;
    if (tried.has(`${mode} ${distance}`)) continue;
    tried.add(`${mode} ${distance}`);
    const move = distance === 0 ? undefined : movement;
    if (move) expect(resolveMovementBandMode(move)).toBe(mode);
    expect([mode, distance, evasion]).toEqual([
      mode,
      distance,
      shotAt(file, climbed, move),
    ]);
  }
  expect(tried.size).toBeGreaterThan(1);
});
