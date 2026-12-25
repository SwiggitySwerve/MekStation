import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { resolveAllAttacks } from '@/utils/gameplay/gameSession';

import { runPhysicalAttackPhase } from '../GameEngine.phases';
import { makeMediumLaser } from './attackSessionFixtures';
import {
  advanceTo,
  battle,
  grid,
  MOVER,
  playLiveTurn,
  type Profiles,
  profiles,
} from './computerTurnFixtures';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';

const PATHS: Record<
  string,
  (session: IGameSession, by: Profiles) => readonly IGameEvent[]
> = {
  'a live battle': (session, by) =>
    playLiveTurn(session, by).events.slice(session.events.length),
  'auto-resolve': (session, by) =>
    runPhysicalAttackPhase({
      session,
      ...by,
      pilotingByUnit: new Map(),
      d6Roller: () => 6,
      grid,
    }).events.slice(session.events.length),
  'the simulator': ({ id, currentState }, by) => {
    const events: IGameEvent[] = [];
    const guns = (unitId: string) => by.weaponsByUnit.get(unitId) ?? [];
    // The simulator keeps the guns fired on the unit, a session in its events.
    runPhysicalAttackForUnit({
      currentState: {
        ...currentState,
        units: Object.fromEntries(
          Object.entries(currentState.units).map(([unitId, unit]) => [
            unitId,
            {
              ...unit,
              weaponsFiredThisTurn: guns(unitId).map((gun) => gun.id),
              weaponLocationById: Object.fromEntries(
                guns(unitId).map((gun) => [gun.id, gun.location ?? '']),
              ),
            },
          ]),
        ),
      },
      unitId: MOVER,
      botPlayer: by.botPlayer,
      events,
      gameId: id,
      random: new SeededRandom(1),
      d6Roller: () => 6,
      grid,
    });
    return events;
  },
};

const gunIn = (location: string): IWeapon =>
  makeMediumLaser(location, { location, mountingArc: FiringArc.Front });

/** What the mover does hand to hand after firing every gun it has. */
function physicalAfterFiring(
  play: (session: IGameSession, by: Profiles) => readonly IGameEvent[],
  ...locations: readonly string[]
) {
  const by = profiles(1, ...locations.map(gunIn));
  const adjacent = battle({ q: 0, r: 1 }, { mover: { q: 0, r: 0 } });
  // Every shot misses, so the weapon phase changes nothing but the guns used.
  const shot = resolveAllAttacks(
    playLiveTurn(advanceTo(adjacent, GamePhase.WeaponAttack), by),
    () => roll2d6(() => 1),
  );
  expect(
    shot.events.filter(({ type }) => type === GameEventType.AttackResolved),
  ).toHaveLength(locations.length);
  const events = play(advanceTo(shot, GamePhase.PhysicalAttack), by).filter(
    ({ payload }) => (payload as { attackerId?: string }).attackerId === MOVER,
  );
  const declared = events
    .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    .map(({ payload }) => payload as IPhysicalAttackDeclaredPayload);
  const refused = events.some(
    ({ type, payload }) =>
      type === GameEventType.PhysicalAttackResolved &&
      !Number.isFinite((payload as IPhysicalAttackResolvedPayload).toHitNumber),
  );
  return {
    attackType: declared[0]?.attackType,
    limbs: declared.map(({ limb }) => limb),
    refused,
  };
}

describe.each(Object.entries(PATHS))('physical attacks in %s', (_, play) => {
  it.each([
    ['the right leg', ['RIGHT_LEG'], 'kick', ['leftLeg']],
    ['both legs', ['RIGHT_LEG', 'LEFT_LEG'], 'punch', ['leftArm', 'rightArm']],
    [
      'both legs and the right arm',
      ['RIGHT_LEG', 'LEFT_LEG', 'RIGHT_ARM'],
      'punch',
      ['leftArm'],
    ],
  ])('uses a free limb after firing from %s', (_name, guns, type, limbs) => {
    expect(physicalAfterFiring(play, ...guns)).toEqual({
      attackType: type,
      limbs,
      refused: false,
    });
  });

  it('declares nothing once every limb has fired', () => {
    expect(
      physicalAfterFiring(
        play,
        'RIGHT_LEG',
        'LEFT_LEG',
        'RIGHT_ARM',
        'LEFT_ARM',
      ),
    ).toEqual({ attackType: undefined, limbs: [], refused: false });
  });
});
