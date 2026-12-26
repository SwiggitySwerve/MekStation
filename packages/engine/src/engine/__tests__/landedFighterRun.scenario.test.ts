import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
/**
 * An aircraft on the ground taxis and never runs (MegaMek 48fcb2f64
 * LandAirMek.java:416-423, Aero.java:1656-1665), so nothing it does there
 * carries what running does to its shots.
 */
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  resolveRuntimeMovementCapability,
  validateMovement,
} from '@/utils/gameplay/movement';

import { GameEngine } from '../GameEngine';
import { runSpectatorTurn } from '../spectatorTurn';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LAM =
  'battlemechs/2-star-league/experimental/Phoenix Hawk LAM Mk I PHX-HK1';

it('lets the computer taxi a fighter that cannot take off but never run it', () => {
  const fighter = adapted(
    'aerospace/Boomerang Spotter Plane',
    GameSide.Player,
    'fighter',
  );
  const landed = {
    ...fighter,
    aerospaceInit: { ...fighter.aerospaceInit!, altitude: 0 },
  };
  const atlas = adapted(ATLAS, GameSide.Opponent, 'atlas');
  const session = new GameEngine({
    seed: 5,
    mapRadius: 12,
    turnLimit: 10,
    sequencedTurns: true,
  }).createInteractiveSession(
    [landed],
    [atlas],
    [pilot('fighter', GameSide.Player), pilot('atlas', GameSide.Opponent)],
  );
  for (let step = 0; !session.isGameOver(); step++) {
    if (step > 900) throw new Error('The battle never ended');
    runSpectatorTurn(session);
  }
  const declared = session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.MovementDeclared)
    .map(({ payload }) => payload as IMovementDeclaredPayload)
    .filter(({ unitId }) => unitId === 'fighter')
    .map(({ movementType }) => movementType);
  expect(declared).toContain(MovementType.Walk);
  expect(declared).not.toContain(MovementType.Run);
});

it.each([
  ['fighter', /taxis/],
  ['airmek', undefined],
  ['mek', undefined],
] as const)(
  "bars a Land-Air 'Mech on the ground from running only as a fighter: %s",
  (conversionMode, reason) => {
    const unit = adapted(LAM, GameSide.Player, 'a');
    const { runBarred } = resolveRuntimeMovementCapability(
      { ...unit, conversionMode } as unknown as IUnitGameState,
      toMovementCapability(unit),
    )!;
    if (reason) expect(runBarred).toMatch(reason);
    else expect(runBarred).toBeUndefined();
  },
);

/**
 * On the ground MegaMek lets only a 'Mech or a vehicle evade, and a Land-Air
 * 'Mech is a 'Mech in every mode (MovementDisplay.java:4138).
 */
it.each([
  ['a landed fighter', 'aerospace/Batu D', undefined, false],
  ["a Land-Air 'Mech in fighter mode", LAM, 'fighter', true],
  ["a 'Mech", ATLAS, undefined, true],
] as const)('evading on the ground: %s', (_name, file, mode, allowed) => {
  const source = adapted(file, GameSide.Player, 'a');
  const landed = source.aerospaceInit
    ? { ...source, aerospaceInit: { ...source.aerospaceInit, altitude: 0 } }
    : source;
  const session = new GameEngine({ seed: 5, mapRadius: 6 })
    .createInteractiveSession(
      [landed],
      [adapted(ATLAS, GameSide.Opponent, 'b')],
      [pilot('a', GameSide.Player), pilot('b', GameSide.Opponent)],
    )
    .getSession();
  const unit = {
    ...session.currentState.units.a!,
    ...(mode && { conversionMode: mode }),
  };
  const coord = { q: 0, r: 0 };
  const { valid, error } = validateMovement({
    grid: createHexGrid({ radius: 6 }),
    position: { unitId: 'a', coord, facing: Facing.North, prone: false },
    destination: { q: 0, r: -1 },
    newFacing: Facing.North,
    movementType: MovementType.Evade,
    capability: resolveRuntimeMovementCapability(
      unit,
      toMovementCapability(landed),
    )!,
  });
  expect(valid).toBe(allowed);
  if (!allowed) expect(error).toMatch(/cannot evade/);
});
