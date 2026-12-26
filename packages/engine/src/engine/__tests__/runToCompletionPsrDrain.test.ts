/**
 * Auto-resolve rolls the piloting checks of each phase when it ends (MegaMek
 * 48fcb2f64 TWPhaseEndManager.java:157, 209, 240). Once it queued them and the
 * next turn boundary dropped them.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  type ICoolingFlawCheckedPayload,
  type IPSRResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IPhaseChangedPayload,
} from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';

/** What the two 'Mechs hit with; a gun without a location bars kicks. */
interface IForce {
  readonly damage?: number;
  readonly tonnage?: number;
  readonly location?: string;
  readonly unitQuirks?: readonly string[];
}

function weapon(id: string, damage: number): IWeapon {
  return {
    id,
    name: id,
    shortRange: 1,
    mediumRange: 1,
    longRange: 1,
    damage,
    heat: 0,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function adapted(
  id: string,
  side: GameSide,
  { damage = 1, tonnage, location }: IForce = {},
): IAdaptedUnit {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [{ ...weapon(`${id}-laser`, damage), location }],
    ...(tonnage !== undefined && { tonnage }),
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function gameUnit(
  id: string,
  side: GameSide,
  { tonnage, unitQuirks }: IForce = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
    ...(tonnage !== undefined && { tonnage }),
    ...(unitQuirks && { unitQuirks }),
  };
}

/** The C4 auto-resolve baseline setup: one Mek per side, 1-damage 1-hex lasers. */
function play(seed: number, mapRadius = 7, force: IForce = {}): IGameSession {
  const player = adapted('player-1', GameSide.Player, force);
  const opponent = adapted('opponent-1', GameSide.Opponent, force);
  return new GameEngine({ seed, turnLimit: 20, mapRadius }).runToCompletion(
    [player],
    [opponent],
    [
      gameUnit(player.id, player.side, force),
      gameUnit(opponent.id, opponent.side, force),
    ],
  );
}

/** Rolled as the unit moves, not queued. */
const ROLLED_AT_ONCE: ReadonlySet<string | undefined> = new Set([
  PSRTrigger.SwampUnstuck,
  PSRTrigger.StandingUp,
]);

const isQueuedPsr = (event: IGameEvent): boolean =>
  (event.type === GameEventType.PSRTriggered ||
    event.type === GameEventType.PSRResolved) &&
  !ROLLED_AT_ONCE.has((event.payload as { reasonCode?: string }).reasonCode);

const raisedByGyroHit = (event: IGameEvent): boolean =>
  event.type === GameEventType.PSRTriggered &&
  (event.payload as { reasonCode?: string }).reasonCode === PSRTrigger.GyroHit;

describe('GameEngine.runToCompletion PSR drain', () => {
  it('resolves queued checks before the last alternating round ends', () => {
    const opponent = adapted('opponent', GameSide.Opponent);
    const player = adapted('player', GameSide.Player);
    const host = new GameEngine({
      seed: 42,
      turnLimit: 1,
      mapRadius: 3,
      sequencedTurns: true,
    }).createInteractiveSession(
      [player],
      [opponent],
      [gameUnit(player.id, player.side), gameUnit(opponent.id, opponent.side)],
      {},
      { id: 'final-round-check' },
    );
    host.advancePhase();
    host.advancePhase(GameSide.Player);
    for (const phase of [GamePhase.Movement, GamePhase.WeaponAttack]) {
      expect(host.getState().phase).toBe(phase);
      host.passActivation(player.id);
      host.passActivation(opponent.id);
      if (phase === GamePhase.WeaponAttack) {
        // A known 20-point impact removes any dependence on the bot's target
        // selection or hit roll. The engine owns the resulting PSR and die.
        host.appendEvent(
          createDamageAppliedEvent({
            gameId: host.getSession().id,
            sequence: host.getSession().events.length,
            turn: 1,
            unitId: opponent.id,
            location: 'center_torso',
            damage: 20,
            armorRemaining: 11,
            structureRemaining: 21,
            locationDestroyed: false,
          }),
        );
      }
      host.advancePhase();
    }
    host.advancePhase(); // physical to heat
    host.advancePhase(); // heat through the final end checks
    const game = host.getSession();
    const rolls = game.events.filter(isQueuedPsr);
    expect(rolls.map((e) => e.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
    ]);
    expect(rolls[1].phase).toBe(GamePhase.WeaponAttack);
    expect(game.currentState.units[opponent.id].pendingPSRs ?? []).toEqual([]);
    expect(game.events.at(-1)?.type).toBe(GameEventType.GameEnded);
  });

  it('T-D1 resolves every queued PSR in its own turn and phase', () => {
    let queued = 0;
    // Retain both original runs. The small board also puts the one-hex
    // attacks in reach and produces an actual gyro-hit check.
    const gyroHit = Array.from({ length: 60 }, (_, index) => index + 1).find(
      (seed) => play(seed, 1).events.some(raisedByGyroHit),
    );
    if (gyroHit === undefined) throw new Error('No seed hits a gyro');
    for (const [seed, mapRadius] of [
      [42, 7],
      [12345, 7],
      [gyroHit, 1],
    ] as const) {
      const session = play(seed, mapRadius);
      const byTurn = new Map<string, { triggered: number; resolved: number }>();
      for (const event of session.events.filter(isQueuedPsr)) {
        const when = `${event.turn} ${event.phase}`;
        const entry = byTurn.get(when) ?? { triggered: 0, resolved: 0 };
        if (event.type === GameEventType.PSRTriggered) {
          entry.triggered++;
          queued++;
        } else {
          entry.resolved++;
        }
        byTurn.set(when, entry);
      }
      for (const [when, counts] of byTurn) {
        expect({ seed, when, resolved: counts.resolved }).toEqual({
          seed,
          when,
          resolved: counts.triggered,
        });
      }
      for (const unit of Object.values(session.currentState.units)) {
        expect(unit.pendingPSRs ?? []).toEqual([]);
      }
    }
    expect(queued).toBeGreaterThan(0);
  });

  // TWGameManager.java:17837-17860 asks after weapons and after melee alike.
  it.each([
    ['weapon', GamePhase.WeaponAttack, { damage: 20 }],
    [
      'melee',
      GamePhase.PhysicalAttack,
      { tonnage: 100, location: 'center_torso' },
    ],
  ] as const)(
    'asks for the roll after 20 %s damage in one phase',
    (_cause, phase, force) => {
      let owed = 0;
      for (const seed of [1, 2, 3]) {
        const { id, events } = play(seed, 1, force);
        let start = 0;
        events.forEach((event, index) => {
          if (event.type !== GameEventType.PhaseChanged) return;
          const during = events.slice(start, index);
          start = index;
          const { fromPhase } = event.payload as IPhaseChangedPayload;
          if (fromPhase !== phase) return;
          const { units } = deriveState(id, events.slice(0, index));
          for (const unit of Object.values(units)) {
            // Only a standing 'Mech can fall.
            if (unit.destroyed || unit.prone) continue;
            if ((unit.damageThisPhase ?? 0) < 20) continue;
            owed++;
            expect(
              during.filter(
                ({ type, payload }) =>
                  type === GameEventType.PSRResolved &&
                  (payload as IPSRResolvedPayload).unitId === unit.id &&
                  (payload as IPSRResolvedPayload).reasonCode ===
                    PSRTrigger.PhaseDamage20Plus,
              ),
            ).toHaveLength(1);
          }
        });
      }
      expect(owed).toBeGreaterThan(0);
    },
  );

  it('counts a melee hit once in the damage of its phase', () => {
    let hits = 0;
    const force = { tonnage: 50, location: 'center_torso' };
    for (const seed of [1, 2, 3]) {
      const { id, events } = play(seed, 1, force);
      let start = 0;
      events.forEach((event, index) => {
        if (event.type !== GameEventType.PhaseChanged) return;
        const phase = events.slice(start, index);
        start = index;
        const { fromPhase } = event.payload as IPhaseChangedPayload;
        if (fromPhase !== GamePhase.PhysicalAttack) return;
        const { units } = deriveState(id, events.slice(0, index));
        for (const unit of Object.values(units)) {
          const taken = phase
            .filter(({ type }) => type === GameEventType.DamageApplied)
            .map(({ payload }) => payload as IDamageAppliedPayload)
            .filter(({ unitId }) => unitId === unit.id)
            .reduce((sum, hit) => sum + (hit.phaseDamage ?? hit.damage), 0);
          if (taken > 0) hits++;
          expect(unit.damageThisPhase ?? 0).toBe(taken);
        }
      });
    }
    expect(hits).toBeGreaterThan(0);
  });

  // TWPhaseEndManager.java:211: the weapon phase ends with the check.
  it('checks a flawed cooling system after 20 damage in one phase', () => {
    const force = { damage: 20, unitQuirks: ['flawed_cooling'] };
    let owed = 0;
    for (const seed of [1, 2, 3]) {
      const { id, events } = play(seed, 1, force);
      events.forEach((event, index) => {
        if (event.type !== GameEventType.PhaseChanged) return;
        const { fromPhase } = event.payload as IPhaseChangedPayload;
        if (fromPhase !== GamePhase.WeaponAttack) return;
        const before = events.slice(0, index);
        for (const unit of Object.values(deriveState(id, before).units)) {
          if (unit.destroyed || (unit.damageThisPhase ?? 0) < 20) continue;
          owed++;
          expect(
            before.filter(
              ({ type, payload }) =>
                type === GameEventType.CoolingFlawChecked &&
                (payload as ICoolingFlawCheckedPayload).unitId === unit.id,
            ),
          ).not.toHaveLength(0);
        }
      });
    }
    expect(owed).toBeGreaterThan(0);
  });

  it.each([7, 1])(
    'T-D2 the drain draws from the seeded stream, so a seed repeats exactly (radius %i)',
    (mapRadius) => {
      const strip = (session: IGameSession) =>
        session.events.map(({ type, turn, phase, payload }) => ({
          type,
          turn,
          phase,
          payload,
        }));
      expect(strip(play(42, mapRadius))).toEqual(strip(play(42, mapRadius)));
    },
  );
});
