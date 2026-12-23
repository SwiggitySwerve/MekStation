import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { scoreFacing } from '@/simulation/ai/MoveAI.scoring';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import { runWeaponAttackForUnit } from '@/simulation/runner/phases/weaponAttackUnit';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
  MovementType,
} from '@/types/gameplay';
import { torsoTwist } from '@/utils/gameplay/gameSessionTorsoTwist';

import { runAttackPhase, runMovementPhase } from '../GameEngine.phases';
import { makeMediumLaser } from './attackSessionFixtures';
import {
  advanceTo,
  battle,
  grid,
  MOVER,
  playLiveTurn,
  type Profiles,
  profiles,
  TARGET,
} from './computerTurnFixtures';

const mover = { q: 0, r: 0 };
// The mover faces south.
const besideIt = { q: 4, r: -2 };
const behindIt = { q: 0, r: -4 };
const aheadOfIt = { q: 0, r: 4 };

const ATTACKS: Record<
  string,
  (session: IGameSession, by: Profiles) => readonly IGameEvent[]
> = {
  'a live battle': (session, by) =>
    playLiveTurn(session, by).events.slice(session.events.length),
  'auto-resolve': (session, by) =>
    runAttackPhase(
      session,
      by.botPlayer,
      by.weaponsByUnit,
      by.gunneryByUnit,
      grid,
    ).events.slice(session.events.length),
  'the simulator': ({ id, currentState }, by) => {
    const events: IGameEvent[] = [];
    runWeaponAttackForUnit({
      currentState,
      unitId: MOVER,
      botPlayer: by.botPlayer,
      allAIUnits: Object.values(currentState.units).map((unit) =>
        toAIUnitState(unit, by.weaponsByUnit.get(unit.id)),
      ),
      events,
      gameId: id,
      d6Roller: () => 6,
      grid,
      weaponsByUnit: by.weaponsByUnit,
      getOrSeedManifest: () => ({}),
    });
    return events;
  },
};

function shotsAt(
  play: (session: IGameSession, by: Profiles) => readonly IGameEvent[],
  target: IHexCoordinate,
  ...guns: readonly IWeapon[]
) {
  const session = advanceTo(battle(target, { mover }), GamePhase.WeaponAttack);
  const events = play(session, profiles(1, ...guns)).filter(
    ({ actorId }) => actorId === MOVER,
  );
  return {
    twist: events.find(({ type }) => type === GameEventType.FacingChanged)
      ?.payload,
    fired: events.some(({ type }) => type === GameEventType.AttackDeclared),
    refused: events.some(({ type }) => type === GameEventType.AttackInvalid),
  };
}

describe.each(Object.entries(ATTACKS))('torso twist in %s', (_, play) => {
  it('turns the torso to fire at an enemy beside it', () => {
    expect(shotsAt(play, besideIt)).toEqual({
      twist: expect.objectContaining({ secondaryFacing: Facing.Southeast }),
      fired: true,
      refused: false,
    });
  });

  it('keeps the torso straight when that fires as well', () => {
    expect(shotsAt(play, aheadOfIt)).toEqual({
      twist: undefined,
      fired: true,
      refused: false,
    });
  });

  it('keeps the torso straight when no twist reaches the enemy', () => {
    expect(shotsAt(play, behindIt)).toEqual({
      twist: undefined,
      fired: false,
      refused: false,
    });
  });

  it('turns away when that brings a rear gun to bear', () => {
    const rearGun = makeMediumLaser('laser', { mountingArc: FiringArc.Rear });
    expect(shotsAt(play, besideIt, rearGun).twist).toEqual(
      expect.objectContaining({ secondaryFacing: Facing.Southwest }),
    );
  });
});

describe('a twisted unit that stands still next turn', () => {
  const immobile = { walkMP: 0, runMP: 0, jumpMP: 0 };
  const MOVES: Record<string, (session: IGameSession, by: Profiles) => Facing> =
    {
      'a live battle': (session, by) =>
        torso(playLiveTurn(session, by).currentState),
      'auto-resolve': (session, by) =>
        torso(
          runMovementPhase(
            session,
            grid,
            by.botPlayer,
            by.weaponsByUnit,
            by.movementByUnit,
            by.gunneryByUnit,
          ).currentState,
        ),
      'the simulator': ({ id, currentState }, by) =>
        torso(
          runMovementUnitTurn({
            currentState,
            unitId: MOVER,
            botPlayer: by.botPlayer,
            grid,
            events: [],
            gameId: id,
            weaponsByUnit: by.weaponsByUnit,
            movementCapabilitiesByUnit: by.movementByUnit,
            d6Roller: () => 6,
          }),
        ),
    };
  function torso({ units }: IGameSession['currentState']): Facing {
    const { facing, secondaryFacing, movementThisTurn } = units[MOVER];
    expect(movementThisTurn).toBe(MovementType.Stationary);
    return secondaryFacing ?? facing;
  }

  it.each(Object.entries(MOVES))('faces ahead again in %s', (_, move) => {
    let session = advanceTo(
      battle(besideIt, { mover }),
      GamePhase.WeaponAttack,
    );
    session = torsoTwist(session, MOVER, Facing.Southeast);
    session = advanceTo(session, GamePhase.Movement);
    const by = profiles(1);
    by.movementByUnit.set(MOVER, immobile);
    by.movementByUnit.set(TARGET, immobile);
    expect(session.currentState.units[MOVER].secondaryFacing).toBe(
      Facing.Southeast,
    );
    expect(move(session, by)).toBe(Facing.South);
  });
});

describe('where a unit that can twist chooses to face', () => {
  /** The score of facing south at the origin with the enemy at `position`. */
  function facingScore(position: IHexCoordinate, isRetreating = false) {
    const { units } = battle(aheadOfIt, { mover }).currentState;
    const by = profiles(1);
    const attacker = {
      ...toAIUnitState(units[MOVER], by.weaponsByUnit.get(MOVER)),
      isRetreating,
    };
    const enemy = { ...toAIUnitState(units[TARGET]), position };
    return scoreFacing(
      {
        destination: mover,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpCost: 1,
        heatGenerated: 1,
      },
      { attacker, allUnits: [enemy], grid, highestThreatTarget: enemy },
    );
  }

  it('prefers to face the enemy, then to reach it with a twist', () => {
    expect(facingScore(aheadOfIt)).toBeGreaterThan(facingScore(besideIt));
    expect(facingScore(besideIt)).toBeGreaterThan(0);
    expect(facingScore(behindIt)).toBe(0);
  });

  it('expects no twist from a retreating unit, which never makes one', () => {
    expect(facingScore(aheadOfIt, true)).toBeGreaterThan(0);
    expect(facingScore(besideIt, true)).toBe(0);
  });
});
