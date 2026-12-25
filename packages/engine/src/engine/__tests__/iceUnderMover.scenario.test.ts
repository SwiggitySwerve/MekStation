/**
 * Ice over water that breaks under a unit walking or landing on it (MegaMek
 * 48fcb2f64 MovePathHandler.java:1580-1612, 4180-4225).
 */
import type {
  IMovementInterruptedPayload,
  IPSRResolvedPayload,
  ITerrainFeature,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const WOLVERINE = 'battlemechs/2-star-league/standard/Wolverine WVR-6R';
const WATER: ITerrainFeature = { type: TerrainType.Water, level: 2 };
const ICE: ITerrainFeature = { type: TerrainType.Ice, level: 1 };
/** The piloting roll for the step onto the ice. Each of its dice reads a pair. */
const KEEPS_ITS_FEET = [6, 6, 6, 6];

/** `unit` goes two hexes ahead, over or onto ice in the hex `at`. */
function cross(
  unit: string,
  dice: readonly number[],
  {
    at = 1,
    type = MovementType.Walk,
    over = [WATER],
  }: {
    readonly at?: number;
    readonly type?: MovementType;
    readonly over?: readonly ITerrainFeature[];
  } = {},
) {
  const battle = catalogBattle(unit, 10, ATLAS);
  const { session } = battle;
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  const { position } = session.getSession().currentState.units.attacker;
  const ahead = (hexes: number) => ({ q: position.q, r: position.r - hexes });
  const { hexes } = session.getGrid();
  const key = `${ahead(at).q},${ahead(at).r}`;
  hexes.set(key, {
    ...hexes.get(key)!,
    terrain: JSON.stringify([...over, ICE]),
  });
  const from = session.getSession().events.length;
  battle.load(dice);
  session.applyMovement('attacker', ahead(2), Facing.North, type);
  const log = session.getSession();
  const added = log.events.slice(from);
  const of = (wanted: GameEventType) =>
    added.filter((event) => event.type === wanted);
  return {
    log,
    of,
    ahead,
    mover: log.currentState.units.attacker,
    iceLeft: terrainFeaturesFromString(hexes.get(key)!.terrain).some(
      (feature) => feature.type === TerrainType.Ice,
    ),
    stop: of(GameEventType.MovementInterrupted)[0]?.payload as
      | IMovementInterruptedPayload
      | undefined,
  };
}

describe('walking on ice over water', () => {
  it('breaks the ice on 6 only', () => {
    const { iceLeft, mover, ahead } = cross(ATLAS, [...KEEPS_ITS_FEET, 5]);
    expect(iceLeft).toBe(true);
    expect(mover.prone).not.toBe(true);
    expect(mover.position).toEqual(ahead(2));
  });

  it("drops a 'Mech in where it broke, and ends its move there", () => {
    const { iceLeft, mover, ahead, stop, of, log } = cross(ATLAS, [
      ...KEEPS_ITS_FEET,
      6,
    ]);
    expect(iceLeft).toBe(false);
    expect(of(GameEventType.UnitFell)).toHaveLength(1);
    expect(stop).toMatchObject({
      cause: 'fall',
      at: ahead(1),
      hexesMoved: 1,
      path: [ahead(0), ahead(1)],
    });
    // It may use the MP it has left, as after any fall.
    expect(mover).toMatchObject({
      prone: true,
      position: ahead(1),
      lockState: LockState.Planning,
    });
    expect(deriveState(log.id, log.events).units).toEqual(
      log.currentState.units,
    );
  });

  it('takes a tank with it', () => {
    const { iceLeft, mover, ahead } = cross(
      'vehicles/Demolisher II Heavy Tank',
      [6],
    );
    expect(iceLeft).toBe(false);
    expect(mover).toMatchObject({ destroyed: true, position: ahead(1) });
  });

  it('lets a hovercraft go on over the open water', () => {
    const { iceLeft, mover, ahead, stop } = cross(
      'vehicles/Pegasus Scout Hover Tank',
      [6],
    );
    expect(iceLeft).toBe(false);
    expect(stop).toBeUndefined();
    expect(mover).toMatchObject({ destroyed: false, position: ahead(2) });
  });

  it.each([
    [
      'under infantry',
      'infantry/clan-foot-point-rifle',
      { type: MovementType.Run },
    ],
    ['with no water below', ATLAS, { over: [] }],
    [
      'under a bridge',
      ATLAS,
      { over: [WATER, { type: TerrainType.Bridge, level: 1 }] },
    ],
  ])('never breaks %s', (_name, unit, setting) => {
    const sixes = Array.from({ length: 24 }, () => 6);
    expect(cross(unit, sixes, setting).iceLeft).toBe(true);
  });
});

describe('a jump that lands on ice over water', () => {
  const land = (dice: readonly number[]) =>
    cross(WOLVERINE, dice, { at: 2, type: MovementType.Jump });
  const rolls = ({ of }: ReturnType<typeof land>) =>
    of(GameEventType.PSRResolved).map(
      ({ payload }) => payload as IPSRResolvedPayload,
    );

  it('breaks it on 4 or more', () => {
    const landed = land([4]);
    expect(landed.iceLeft).toBe(false);
    expect(rolls(landed)).toEqual([]);
    expect(landed.mover).toMatchObject({
      prone: true,
      position: landed.ahead(2),
      lockState: LockState.Locked,
    });
  });

  it('asks for a piloting roll when it holds', () => {
    const landed = land([3, 6, 6, 6, 6]);
    expect(landed.iceLeft).toBe(true);
    // Piloting 5, 1 for the cramped cockpit, 4 for the ice.
    expect(rolls(landed)).toEqual([
      expect.objectContaining({ passed: true, targetNumber: 10 }),
    ]);
    expect(landed.mover.prone).not.toBe(true);
  });

  it('falls on a failed roll, and through the ice on a 6 after that', () => {
    const lies = land([3, 1, 1, 1, 1]);
    expect(lies.of(GameEventType.UnitFell)).toHaveLength(1);
    expect(lies.iceLeft).toBe(true);

    const sinks = land([3, 1, 1, 1, 1, ...Array.from({ length: 40 }, () => 6)]);
    expect(sinks.of(GameEventType.UnitFell)).toHaveLength(2);
    expect(sinks.iceLeft).toBe(false);
  });
});
