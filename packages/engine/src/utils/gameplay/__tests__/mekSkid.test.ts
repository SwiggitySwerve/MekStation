/**
 * A running 'Mech that turns on pavement or ice rolls where it turns. A failure
 * drops it there and slides it on (MegaMek 48fcb2f64 MovePathHandler.java:
 * 3636-3690, TWGameManager.java:4730-5520).
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IMovementInterruptedPayload,
  type IPSRResolvedPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';

const unit = (id: string, side: GameSide): IGameUnit =>
  ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    unitType: 'BattleMech',
    tonnage: 50,
  }) as IGameUnit;

const add = (hex: IHexCoordinate, facing: number): IHexCoordinate => {
  const delta = AXIAL_DIRECTION_DELTAS[(facing % 6) as Facing];
  return { q: hex.q + delta.q, r: hex.r + delta.r };
};

interface IScene {
  /** Dice in the order drawn; fours after them. */
  readonly dice: readonly number[];
  readonly surface?: TerrainType;
  /** Elevation of the second hex straight on past the turn. */
  readonly farElevation?: number;
}

/** Run four hexes straight, turn one hexside, run one more. */
function run({
  dice,
  surface = TerrainType.Pavement,
  farElevation = 0,
}: IScene) {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [unit('m1', GameSide.Player), unit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const { position, facing } = session.currentState.units.m1!;
  const straight = [position];
  for (let i = 1; i <= 6; i++) straight.push(add(straight[i - 1]!, facing));
  const turned = ((facing + 1) % 6) as Facing;
  const turnHex = straight[4]!;
  const far = straight[6]!;
  const destination = add(turnHex, turned);
  const hexes = new Map<string, IHex>();
  for (let q = -14; q <= 14; q++) {
    for (let r = -14; r <= 14; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: surface,
        elevation: key === coordToKey(far) ? farElevation : 0,
      });
    }
  }
  const grid: IHexGrid = { config: { radius: 14 }, hexes };
  session = declareMovement(
    session,
    'm1',
    position,
    destination,
    turned,
    MovementType.Run,
    6,
    2,
    [...straight.slice(0, 5), destination],
    { hexesMoved: 5 },
  );
  const queue = [...dice];
  return {
    session: appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability: { walkMP: 6, runMP: 9, jumpMP: 0 },
      d6Roller: () => queue.shift() ?? 4,
    }),
    turnHex,
    past: straight[5]!,
    far,
    destination,
  };
}

const of = (session: IGameSession, type: GameEventType) =>
  session.events.filter((event) => event.type === type);

const interrupted = (session: IGameSession) =>
  of(session, GameEventType.MovementInterrupted).map(
    (event) => event.payload as IMovementInterruptedPayload,
  );

const skidRoll = (session: IGameSession) =>
  of(session, GameEventType.PSRResolved)
    .map((event) => event.payload as IPSRResolvedPayload)
    .find((roll) => roll.reasonCode === PSRTrigger.Skidding)!;

describe("a 'Mech that fails its skid roll", () => {
  it('falls where it turned and slides half the hexes it had moved', () => {
    const { session, turnHex, far } = run({ dice: [1, 1] });
    const live = session.currentState.units.m1!;

    expect(interrupted(session).map(({ cause, at }) => [cause, at])).toEqual([
      ['fall', turnHex],
      ['skid', far],
    ]);
    expect(live.position).toEqual(far);
    expect(live.prone).toBe(true);
    expect(live.skiddedThisTurn).toBe(true);
    expect(live.pendingPSRs ?? []).toEqual([]);
    const replayed = deriveState(session.id, session.events).units.m1!;
    expect(replayed).toEqual(live);
  });

  it('counts as a run again once it slides, after a fall that was a walk', () => {
    const { session } = run({ dice: [1, 1] });

    expect(
      interrupted(session).map(({ movementType, heatChange }) => [
        movementType,
        heatChange,
      ]),
    ).toEqual([
      [MovementType.Walk, -1],
      [MovementType.Run, 1],
    ]);
    expect(session.currentState.units.m1.movementThisTurn).toBe(
      MovementType.Run,
    );
    expect(declaredMovementHeatForUnit(session.events, 'm1')).toBe(2);
  });

  it('shows the route to where the slide ended, not to the fall', () => {
    const { session, past, far } = run({ dice: [1, 1] });
    const declared = of(session, GameEventType.MovementDeclared)[0]!;
    const made = movementAsMade(session.events, declared);

    expect(made.to).toEqual(far);
    expect(made.path?.slice(-2)).toEqual([past, far]);
    expect(made.steps).toBeUndefined();
  });

  it('takes skid damage on top of the fall', () => {
    const { session } = run({ dice: [1, 1] });
    const stopped = run({ dice: [1, 1], farElevation: 2 }).session;
    const hits = (from: IGameSession) =>
      of(from, GameEventType.DamageApplied).map(
        (event) => (event.payload as { readonly damage: number }).damage,
      );

    // 50 tons: 5 to fall, then 3 for each of the two hexes slid.
    expect(hits(session)).toEqual([5, 5, 1]);
    // Stopped by the rise after one hex: 3 against it, then 3 of skid damage.
    expect(hits(stopped)).toEqual([5, 3, 3]);
  });

  it('stops in front of higher ground', () => {
    const { session, past } = run({ dice: [1, 1], farElevation: 2 });

    expect(session.currentState.units.m1!.position).toEqual(past);
  });

  it('falls again when it slides off a drop', () => {
    const { session } = run({ dice: [1, 1], farElevation: -3 });

    expect(of(session, GameEventType.UnitFell)).toHaveLength(2);
  });
});

describe("the skid roll of a 'Mech", () => {
  it('goes where it was ordered on a pass', () => {
    const { session, destination } = run({ dice: [6, 6] });

    expect(interrupted(session)).toHaveLength(0);
    expect(session.currentState.units.m1!.position).toEqual(destination);
    expect(session.currentState.units.m1!.pendingPSRs ?? []).toEqual([]);
  });

  it('is 4 harder on ice than on pavement', () => {
    const paved = skidRoll(run({ dice: [6, 6] }).session);
    const icy = skidRoll(
      run({ dice: [6, 6], surface: TerrainType.Ice }).session,
    );

    expect(icy.targetNumber! - paved.targetNumber!).toBe(4);
  });
});
