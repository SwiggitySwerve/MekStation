/**
 * The end of a phase takes a unit off the field that kept another one from
 * having a turn in it: the battle goes on, and the freed unit acts next phase.
 */
import type { IGameState } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GamePhase, GameSide, MovementType } from '@/types/gameplay';
import {
  SUPPORT_GUN,
  SUPPORT_RULES,
} from '@/utils/gameplay/artillery/artillerySupport';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { createSwarmAttachedEvent } from '@/utils/gameplay/gameEvents/battleArmorSwarm';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { adapted, pilot } from './catalogBattle';
import { expectReloads } from './expectReloads';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const APC = 'vehicles/Heavy Tracked APC';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

const each = <T extends object>(places: T, points: number): T =>
  Object.fromEntries(Object.keys(places).map((place) => [place, points])) as T;

type Unit = IGameState['units'][string];

/** A battle in turns. The host and its friend deploy on the south edge. */
function battle(infantry: string, host = ATLAS, friend = ATLAS) {
  const dice: number[] = [];
  const session = new InteractiveSession(
    5,
    0,
    new SeededRandom(7),
    createMinimalGrid(5),
    [
      adapted(host, GameSide.Player, 'host'),
      adapted(friend, GameSide.Player, 'friend'),
    ],
    [
      adapted(infantry, GameSide.Opponent, 'squad'),
      adapted(ATLAS, GameSide.Opponent, 'foe'),
    ],
    [
      pilot('host', GameSide.Player),
      pilot('friend', GameSide.Player),
      pilot('squad', GameSide.Opponent),
      pilot('foe', GameSide.Opponent),
    ],
    {},
    () => dice.shift() ?? 3,
    [SUPPORT_RULES[GameSide.Opponent]],
    ['elimination'],
    7,
    undefined,
    undefined,
    { id: 'host-leaves', sequencedTurns: true },
  );
  const units = () => session.getState().units;
  /** Everyone passes until it is this unit's turn, or nobody's. */
  const passAll = (until?: string): void => {
    for (
      let id = session.getActiveUnitId();
      id && id !== until;
      id = session.getActiveUnitId()
    )
      session.passActivation(id);
  };
  const playTo = (phase: GamePhase): void => {
    do {
      passAll();
      const { initiativeWinner, phase: now } = session.getState();
      if (now === GamePhase.Initiative && initiativeWinner)
        session.advancePhase(GameSide.Player);
      else session.advancePhase();
    } while (session.getState().phase !== phase);
  };
  /** The infantry clings to the host. */
  const cling = (): void =>
    recordEvent(session, ({ id, currentState }, sequence) =>
      createSwarmAttachedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'squad',
        targetUnitId: 'host',
        rollTotal: 9,
        targetNumber: 5,
      }),
    );
  /** Changes a unit where it stands. */
  const change = (id: string, to: (unit: Unit) => Partial<Unit>): void => {
    const held = session as unknown as {
      session: ReturnType<typeof session.getSession>;
    };
    const { currentState, events } = held.session;
    const unit = currentState.units[id];
    const changed = {
      ...currentState,
      units: { ...currentState.units, [id]: { ...unit, ...to(unit) } },
    };
    stampFoldRevision(changed, events);
    held.session = { ...held.session, currentState: changed };
  };
  /** A shell called on the host lands on it at the end of the next movement,
   * when one more hit destroys it. Everyone has passed by then. */
  const shellHost = (): void => {
    playTo(GamePhase.WeaponAttack);
    passAll('foe');
    session.applyHexAttack({
      attackerId: 'foe',
      hex: units().host.position,
      targetKind: 'artillery',
      weaponIds: [SUPPORT_GUN.weaponId],
    });
    playTo(GamePhase.Movement);
  };
  /** The host has no armor left and one point of structure everywhere. */
  const worn = (): void => {
    change('host', ({ armor, structure, combatState }) => ({
      armor: each(armor, 0),
      structure: each(structure, 1),
      ...(combatState?.kind === 'vehicle'
        ? {
            combatState: {
              ...combatState,
              state: {
                ...combatState.state,
                armor: each(combatState.state.armor, 0),
                structure: each(combatState.state.structure, 1),
              },
            },
          }
        : {}),
    }));
  };
  /** The shell hits the squad too, which has the armor to survive it. */
  const sturdy = (): void =>
    change('squad', ({ armor, combatState }) =>
      combatState?.kind === 'squad'
        ? {
            armor: each(armor, 99),
            combatState: {
              ...combatState,
              state: {
                ...combatState.state,
                troopers: combatState.state.troopers.map((trooper) => ({
                  ...trooper,
                  armorRemaining: 99,
                })),
              },
            },
          }
        : {},
    );
  playTo(GamePhase.Movement);
  return {
    session,
    units,
    passAll,
    playTo,
    cling,
    change,
    shellHost,
    worn,
    sturdy,
    dice,
  };
}

it.each([
  [GamePhase.Movement, SQUAD],
  [GamePhase.Movement, PLATOON],
  [GamePhase.WeaponAttack, SQUAD],
  [GamePhase.PhysicalAttack, SQUAD],
])(
  'goes on when the host leaves the map in the %s phase',
  (phase, infantry) => {
    const { session, units, passAll, playTo, cling } = battle(infantry);
    cling();
    if (phase !== GamePhase.Movement) playTo(phase);
    expect(swarmHostId(units().squad)).toBe('host');
    session.declareWithdrawal('host', 'south');
    passAll();
    // A battle that stopped here was saved like this, and can be played on.
    const { id, events } = session.getSession();
    const reopened = InteractiveSession.fromHydratedSession(
      hydrateGameSessionFromEvents(id, events),
      { random: new SeededRandom(7), d6Roller: () => 3 },
    );
    reopened.advancePhase();
    expect(reopened.getState().phase).not.toBe(phase);
    session.advancePhase();
    expect(units().host.hasRetreated).toBe(true);
    expect(swarmHostId(units().squad)).toBeUndefined();
    expect(session.getState().phase).not.toBe(phase);
    if (phase === GamePhase.Movement) {
      session.passActivation(session.getActiveUnitId()!);
      expect(session.getActiveUnitId()).toBe('squad');
    }
    expectReloads(session.getSession());
  },
);

it('goes on when a shell destroys the host after the last move', () => {
  const { session, units, passAll, cling, shellHost, worn, sturdy, dice } =
    battle(SQUAD);
  shellHost();
  cling();
  worn();
  sturdy();
  passAll();
  dice.push(6, 6);
  session.advancePhase();
  expect(units().host.destroyed).toBe(true);
  expect(units().squad.destroyed).toBe(false);
  expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
});

it("goes on when the holder of a 'Mech's chain whip leaves the map", () => {
  const { session, units, passAll, change } = battle(SQUAD);
  const grip = { isChainWhipGrappled: true, grappleSide: 'left' } as const;
  change('host', () => ({
    ...grip,
    grappledUnitId: 'foe',
    isGrappleAttacker: true,
  }));
  change('foe', () => ({
    ...grip,
    grappledUnitId: 'host',
    isGrappleAttacker: false,
  }));
  session.declareWithdrawal('host', 'south');
  passAll();
  expect(units().foe.grappledUnitId).toBe('host');
  session.advancePhase();
  expect(units().foe.grappledUnitId).toBeUndefined();
  expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
});

it('goes on when a shell destroys a carrier with a platoon aboard', () => {
  const { session, units, passAll, shellHost, worn, dice } = battle(
    SQUAD,
    APC,
    PLATOON,
  );
  passAll('host');
  session.applyMovement(
    'host',
    units().friend.position,
    units().host.facing,
    MovementType.Walk,
    undefined,
    undefined,
    { cargo: { kind: 'load', unitIds: ['friend'] } },
  );
  expect(units().host.passengersAboard).toBe(1);
  shellHost();
  worn();
  passAll();
  dice.push(6, 6);
  session.advancePhase();
  expect(units().host.destroyed).toBe(true);
  // The survivors stand beside the wreck and do nothing more this turn.
  expect(units().friend).toMatchObject({ destroyed: false, cameOffHost: true });
  expect(session.getState().phase).toBe(GamePhase.WeaponAttack);
});
