import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { scoreFacing } from '@/simulation/ai/MoveAI.scoring';
import { runWeaponAttackForUnit } from '@/simulation/runner/phases/weaponAttackUnit';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  MovementType,
} from '@/types/gameplay';
import {
  isAlreadyTwisted,
  torsoTwist,
} from '@/utils/gameplay/gameSessionTorsoTwist';
import { applyEvent, deriveState } from '@/utils/gameplay/gameState';

import { runAttackPhase } from '../GameEngine.phases';
import { makeMediumLaser } from './attackSessionFixtures';
import { catalogBattle, readCatalogUnit } from './catalogBattle';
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

/** A simulated duel between two catalog 'Mechs. */
function duel(seed: number): readonly IGameEvent[] {
  const file = 'battlemechs/2-star-league/standard/Atlas AS7-D';
  const sides = [GameSide.Player, GameSide.Opponent] as const;
  const { units } = catalogBattle(file, 4, file).session.getSession();
  const hydration = new Map(
    sides.map((side, index) => {
      const runnerUnitId = `${side}-1`;
      return [
        runnerUnitId,
        {
          runnerUnitId,
          side,
          position: { q: 0, r: index === 0 ? -2 : 2 },
          fullUnit: readCatalogUnit(file),
          gunnery: 4,
          piloting: 5,
          sourceUnit: units[index],
        },
      ];
    }),
  );
  return new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    hydration,
  ).run({
    seed,
    mapRadius: 5,
    turnLimit: 8,
    unitCount: { player: 1, opponent: 1 },
  }).events;
}

it('starts every simulated turn with all torsos ahead', () => {
  let resets = 0;
  for (let seed = 1; resets === 0 && seed <= 20; seed++) {
    const events = duel(seed);
    let state = deriveState(events[0].gameId, events.slice(0, 1));
    for (const event of events.slice(1)) {
      if (event.type === GameEventType.MovementDeclared) {
        expect(Object.values(state.units).some(isAlreadyTwisted)).toBe(false);
      }
      state = applyEvent(state, event);
      if (
        event.type === GameEventType.FacingChanged &&
        event.phase === GamePhase.Initiative
      ) {
        resets += 1;
      }
    }
  }
  expect(resets).toBeGreaterThan(0);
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
