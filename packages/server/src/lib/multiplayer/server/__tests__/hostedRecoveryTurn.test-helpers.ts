/**
 * Shared version-4 turn driver for the hosted recovery suites. Not a test
 * file.
 *
 * Every command goes through `ServerMatchHost.handleIntent` as the seat
 * that owns it, with that seat as the verified principal, so the host's
 * own ownership gates run: the initiative roll, the winner's order choice
 * (`AdvancePhase` with `firstMover`), a `Pass` for each active unit, and a
 * plain `AdvancePhase` once no unit is active. The driver always hands
 * the first move to the Player side, so the Player's unit acts first in
 * movement and in shooting. Intent ids are derived from the turn, phase
 * and command, so a run split by a restart sends the same ids as one run.
 *
 * Also here: the server dice script, the log normalisation, the two-laser
 * attack and the roll check those suites compare their runs with.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { SeededD6Roller } from '@/simulation/core';
import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { ServerMatchHost } from '../ServerMatchHost';

import { nextRecoveryTurnStep } from './interactiveRecoveryTurn.test-helpers';

/** Initiative roll, winner's order choice, a unit's pass, or a plain advance. */
type HostedStepKind = 'roll' | 'order' | 'advance' | `pass-${string}`;

export interface IHostedSeats {
  readonly player: string;
  readonly opponent: string;
}

export interface IHostedCommand {
  readonly intentId: string;
  readonly playerId: string;
  readonly intent: IIntent['intent'];
}

export interface IHostedTurnDriver {
  readonly seatOf: (side: GameSide) => string;
  readonly envelope: (
    intentId: string,
    intent: IIntent['intent'],
    playerId?: string,
  ) => IIntent;
  /** Submit as `playerId`; the command must be accepted and append events. */
  readonly submit: (
    host: ServerMatchHost,
    command: IHostedCommand,
  ) => Promise<void>;
  readonly step: (host: ServerMatchHost, tag: string) => Promise<void>;
  /** Step until `turn` (default: the current turn) reaches `phase`. */
  readonly driveTo: (
    host: ServerMatchHost,
    tag: string,
    phase: GamePhase,
    turn?: number,
  ) => Promise<void>;
  /** Step until the current phase closes. */
  readonly finishPhase: (host: ServerMatchHost, tag: string) => Promise<void>;
  /** Roll, choose, pass movement: the weapon-attack phase stands open. */
  readonly playToWeaponAttack: (
    host: ServerMatchHost,
    tag: string,
  ) => Promise<void>;
}

const MAX_STEPS = 24;

export function createHostedTurnDriver(
  matchId: string,
  seats: IHostedSeats = { player: 'host', opponent: 'guest' },
): IHostedTurnDriver {
  const seatOf = (side: GameSide): string =>
    side === GameSide.Opponent ? seats.opponent : seats.player;

  const envelope = (
    intentId: string,
    intent: IIntent['intent'],
    playerId = seats.player,
  ): IIntent =>
    ({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId,
      intentId,
      intent,
    }) as IIntent;

  const submit = async (
    host: ServerMatchHost,
    { intentId, playerId, intent }: IHostedCommand,
  ): Promise<void> => {
    const connection = `conn-${playerId}`;
    // A scripted burst outpaces a human seat; the per-connection limiter
    // has its own suite (IntentRateLimiter), so each command starts fresh.
    host.releaseConnection(connection);
    const before = host.getSessionForTests().events.length;
    const messages = await host.handleIntent(
      envelope(intentId, intent, playerId),
      connection,
      playerId,
    );
    expect(messages.filter((message) => message.kind === 'Error')).toEqual([]);
    expect(host.getSessionForTests().events.length).toBeGreaterThan(before);
  };

  /** The one real command the match is waiting on, and what kind it is. */
  const nextCommand = (
    session: IGameSession,
    tag: string,
  ): { readonly kind: HostedStepKind; readonly command: IHostedCommand } => {
    const state = session.currentState;
    expect(state.sequencedTurns).toBe(true);
    expect(state.status).toBe(GameStatus.Active);
    const { side, intent } = nextRecoveryTurnStep(session, GameSide.Player);
    const kind: HostedStepKind =
      intent.kind === 'Pass'
        ? `pass-${intent.unitId}`
        : intent.firstMover !== undefined
          ? 'order'
          : state.phase === GamePhase.Initiative
            ? 'roll'
            : 'advance';
    return {
      kind,
      command: {
        intentId: `${tag}-t${state.turn}-${state.phase}-${kind}`,
        playerId: side === null ? seats.player : seatOf(side),
        intent,
      },
    };
  };

  const step = async (host: ServerMatchHost, tag: string): Promise<void> => {
    const { kind, command } = nextCommand(host.getSessionForTests(), tag);
    await submit(host, command);
    const session = host.getSessionForTests();
    // Version 4: a roll only names the winner; the winner's choice opens movement.
    if (kind === 'roll') {
      expect(session.currentState.phase).toBe(GamePhase.Initiative);
      expect(pendingInitiativeWinner(session)).not.toBeNull();
    }
    if (kind === 'order') {
      expect(session.currentState.phase).toBe(GamePhase.Movement);
      expect(session.currentState.firstMover).toBe(GameSide.Player);
    }
  };

  const driveTo = async (
    host: ServerMatchHost,
    tag: string,
    phase: GamePhase,
    turn = host.getSessionForTests().currentState.turn,
  ): Promise<void> => {
    for (let guard = 0; guard < MAX_STEPS; guard += 1) {
      const state = host.getSessionForTests().currentState;
      if (state.turn === turn && state.phase === phase) return;
      await step(host, tag);
    }
    const state = host.getSessionForTests().currentState;
    expect({ turn: state.turn, phase: state.phase }).toEqual({ turn, phase });
  };

  const finishPhase = async (
    host: ServerMatchHost,
    tag: string,
  ): Promise<void> => {
    const { turn, phase } = host.getSessionForTests().currentState;
    for (let guard = 0; guard < MAX_STEPS; guard += 1) {
      const state = host.getSessionForTests().currentState;
      if (state.turn !== turn || state.phase !== phase) return;
      await step(host, tag);
    }
    throw new Error(`turn ${turn} ${phase} never closed`);
  };

  const playToWeaponAttack = async (
    host: ServerMatchHost,
    tag: string,
  ): Promise<void> => {
    await driveTo(host, tag, GamePhase.Movement);
    await driveTo(host, tag, GamePhase.WeaponAttack);
  };

  return {
    seatOf,
    envelope,
    submit,
    step,
    driveTo,
    finishPhase,
    playToWeaponAttack,
  };
}

/**
 * The server-supplied dice callback: a fixed script indexed by draw.
 * Its values are chosen independently of any seed, so a roll that
 * matched the public seed's stream instead would show up as a diff.
 */
const SCRIPT = [3, 5, 2, 6, 1, 4, 6, 2, 5, 3, 4, 1, 6, 3, 2, 5, 1, 3, 2, 4];

export class ScriptedServerDice {
  draws = 0;
  next = (): number => {
    const index = this.draws;
    this.draws += 1;
    return SCRIPT[index % SCRIPT.length];
  };
  valuesFrom(start: number, count: number): number[] {
    const saved = this.draws;
    this.draws = start;
    const out = Array.from({ length: count }, () => this.next());
    this.draws = saved;
    return out;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Deep copy minus what a wall clock or a random UUID writes. */
export function scrub<T>(value: T): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, field: unknown) =>
      key === 'timestamp' ||
      (key === 'id' && typeof field === 'string' && UUID.test(field))
        ? undefined
        : field,
    ),
  ) as unknown;
}

/**
 * The legacy live path stamps rolls and the intent id on the stored and
 * broadcast copies only; a recovered session is folded from those copies.
 * The in-memory comparison ignores exactly those two stamps; the stored
 * log is compared byte-for-byte separately.
 */
export function unstamped(events: readonly IGameEvent[]): unknown[] {
  return events.map((event) => {
    const {
      rolls: _rolls,
      intentId: _intentId,
      ...payload
    } = event.payload as unknown as Record<string, unknown>;
    return scrub({ ...event, payload });
  });
}

/**
 * The attacker's seat declares two laser shots, the target holds its fire,
 * and the phase close resolves the attack.
 */
export async function playLaserAttack(
  turns: IHostedTurnDriver,
  host: ServerMatchHost,
  attackerId: string,
  targetId: string,
): Promise<IGameSession> {
  // Two energy weapons: dice-bearing, but no ammo and no kill, so the
  // match stays live for the checks that follow.
  const weaponIds = (
    host as unknown as { readonly session: InteractiveSession }
  ).session
    .getUnitWeapons(attackerId)
    .filter((weapon) => /laser/i.test(weapon.name))
    .slice(0, 2)
    .map((weapon) => weapon.id);
  expect(weaponIds).toHaveLength(2);
  // The attacker shoots first; its seat orders the fire.
  expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(attackerId);
  await turns.submit(host, {
    intentId: 'next-attack',
    playerId: turns.seatOf(GameSide.Player),
    intent: { kind: 'Attack', attackerId, targetId, weaponIds },
  });
  // The target holds its fire, and the phase close resolves the attack.
  expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(targetId);
  await turns.finishPhase(host, 'next');
  const session = host.getSessionForTests();
  expect(session.currentState.phase).not.toBe(GamePhase.WeaponAttack);
  expect(session.currentState.status).not.toBe(GameStatus.Completed);
  return session;
}

/** The rolls drawn were the server script's, not the public seed stream's. */
export function expectServerRolls(
  dice: ScriptedServerDice,
  outcome: {
    readonly config: IGameSession['config'];
    readonly nextStored: unknown[];
    readonly drawsBefore: number;
    readonly drawsAfter: number;
  },
): void {
  const consumed = outcome.drawsAfter - outcome.drawsBefore;
  expect(consumed).toBeGreaterThan(0);
  const scripted = dice.valuesFrom(outcome.drawsBefore, consumed);
  const publicStream = new SeededD6Roller(outcome.config.seed!);
  expect(scripted).not.toEqual(
    Array.from({ length: consumed }, () => publicStream.rollD6()),
  );
  const stamped = (
    outcome.nextStored as { payload?: { rolls?: unknown } }[]
  ).flatMap((event) =>
    Array.isArray(event.payload?.rolls)
      ? (event.payload!.rolls as number[])
      : [],
  );
  expect(stamped.length).toBeGreaterThan(0);
  expect(scripted.slice(0, stamped.length)).toEqual(stamped);
}
