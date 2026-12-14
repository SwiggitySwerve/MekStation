/**
 * Post-battle damage and kill credit honour the authoritative
 * `DamageApplied.sourceUnitId` and `UnitDestroyed.killerUnitId` when a
 * producer sets them (native family hits, DropShip cover redirection),
 * and fall back to the last `AttackResolved` attacker only when they are
 * absent (legacy logs).
 *
 * @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
 * @spec openspec/specs/combat-analytics/spec.md (Kill Credit Tracking)
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

const unit = (id: string, side: GameSide) => ({
  ...{ id, name: id, side, unitRef: id, pilotRef: id },
  ...{ gunnery: 4, piloting: 5 },
});

/** `a` and `b` shoot for Player; `t` and `cover` (a DropShip) are Opponent. */
function newSession(): IGameSession {
  return createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['destruction'],
    },
    [
      unit('a', GameSide.Player),
      unit('b', GameSide.Player),
      unit('t', GameSide.Opponent),
      unit('cover', GameSide.Opponent),
    ],
  );
}

function append(
  s: IGameSession,
  type: GameEventType,
  payload: unknown,
): IGameSession {
  const event = {
    id: `e-${s.events.length}`,
    gameId: s.id,
    sequence: s.events.length,
    timestamp: '2026-12-13T00:00:00.000Z',
    type,
    turn: 2,
    phase: GamePhase.WeaponAttack,
    payload,
  } as IGameEvent;
  return appendEvent(s, event);
}

const attack = (s: IGameSession, attackerId: string, targetId: string) =>
  append(s, GameEventType.AttackResolved, {
    attackerId,
    targetId,
    weaponId: 'ppc',
    hit: true,
  });

const damage = (
  s: IGameSession,
  unitId: string,
  amount: number,
  extra: Record<string, unknown> = {},
) =>
  append(s, GameEventType.DamageApplied, {
    unitId,
    location: 'nose',
    damage: amount,
    armorRemaining: 0,
    structureRemaining: 3,
    locationDestroyed: false,
    ...extra,
  });

const destroyed = (
  s: IGameSession,
  unitId: string,
  extra: Record<string, unknown> = {},
) =>
  append(s, GameEventType.UnitDestroyed, {
    unitId,
    cause: 'damage',
    ...extra,
  });

function row(s: IGameSession, id: string) {
  const found = derivePostBattleReport(s).units.find((u) => u.unitId === id);
  if (!found) throw new Error(`no report row for ${id}`);
  return found;
}

const totalDealt = (s: IGameSession) =>
  derivePostBattleReport(s).units.reduce((sum, u) => sum + u.damageDealt, 0);

describe('authoritative source credit', () => {
  it('credits a native hit to its sourceUnitId with no AttackResolved', () => {
    const s = damage(newSession(), 't', 7, { sourceUnitId: 'a' });
    expect(row(s, 'a').damageDealt).toBe(7);
    expect(row(s, 't').damageReceived).toBe(7);
  });

  it('DropShip cover redirection credits the shooter once, the cover receives it', () => {
    let s = attack(newSession(), 'a', 't');
    s = damage(s, 'cover', 9, { sourceUnitId: 'a', attackId: 'atk-1' });
    expect(row(s, 'a').damageDealt).toBe(9);
    expect(row(s, 'cover').damageReceived).toBe(9);
    expect(row(s, 't').damageReceived).toBe(0);
    expect(totalDealt(s)).toBe(9);
  });

  it('a redirected kill without killerUnitId credits the shooter that hit the cover', () => {
    let s = attack(newSession(), 'a', 't');
    s = damage(s, 'cover', 9, { sourceUnitId: 'a' });
    s = destroyed(s, 'cover');
    expect(row(s, 'a').kills).toBe(1);
  });

  it('a third unit hit redirects credit away from the last AttackResolved attacker', () => {
    let s = attack(newSession(), 'b', 't');
    s = damage(s, 't', 4, { sourceUnitId: 'a' });
    expect(row(s, 'a').damageDealt).toBe(4);
    expect(row(s, 'b').damageDealt).toBe(0);
  });

  it('killerUnitId wins over the last AttackResolved attacker', () => {
    let s = attack(newSession(), 'b', 't');
    s = damage(s, 't', 4);
    s = destroyed(s, 't', { killerUnitId: 'a' });
    expect(row(s, 'a').kills).toBe(1);
    expect(row(s, 'b').kills).toBe(0);
  });

  it('an unknown authoritative source credits nobody instead of the fallback attacker', () => {
    let s = attack(newSession(), 'b', 't');
    s = damage(s, 't', 4, { sourceUnitId: 'ghost' });
    s = destroyed(s, 't', { killerUnitId: 'ghost' });
    expect(row(s, 'b').damageDealt).toBe(0);
    expect(row(s, 'b').kills).toBe(0);
    expect(totalDealt(s)).toBe(0);
  });
});

describe('no double counting and no phantom attack', () => {
  it('AttackResolved plus a matching sourceUnitId counts the damage once', () => {
    let s = attack(newSession(), 'a', 't');
    s = damage(s, 't', 5, { sourceUnitId: 'a' });
    s = damage(s, 't', 3, { sourceUnitId: 'a' });
    expect(row(s, 'a').damageDealt).toBe(8);
    expect(totalDealt(s)).toBe(8);
  });

  it('source credit never invents physical attacks, rows or a second kill', () => {
    let s = attack(newSession(), 'a', 't');
    s = damage(s, 'cover', 9, { sourceUnitId: 'a' });
    s = destroyed(s, 'cover', { killerUnitId: 'a' });
    s = destroyed(s, 'cover', { killerUnitId: 'a' });
    const report = derivePostBattleReport(s);
    expect(report.units.map((u) => u.unitId).sort()).toEqual([
      'a',
      'b',
      'cover',
      't',
    ]);
    expect(report.units.every((u) => u.physicalAttacks === 0)).toBe(true);
    expect(row(s, 'a').kills).toBe(1);
  });
});

describe('legacy controls', () => {
  it('legacy logs without source ids still credit the last AttackResolved attacker', () => {
    let s = attack(newSession(), 'b', 't');
    s = damage(s, 't', 6);
    s = destroyed(s, 't');
    expect(row(s, 'b').damageDealt).toBe(6);
    expect(row(s, 'b').kills).toBe(1);
  });

  it('a fog-redacted AttackResolved (no attackerId) credits nobody', () => {
    let s = append(newSession(), GameEventType.AttackResolved, {
      targetId: 't',
      hit: true,
    });
    s = damage(s, 't', 6);
    s = destroyed(s, 't');
    expect(totalDealt(s)).toBe(0);
    expect(derivePostBattleReport(s).units.every((u) => u.kills === 0)).toBe(
      true,
    );
  });

  it('is deterministic across rerenders and does not mutate the session', () => {
    let s = attack(newSession(), 'a', 't');
    s = damage(s, 'cover', 9, { sourceUnitId: 'a' });
    s = destroyed(s, 'cover');
    const before = JSON.stringify(s);
    const first = derivePostBattleReport(s);
    const second = derivePostBattleReport(s);
    expect(second).toEqual(first);
    expect(JSON.stringify(s)).toBe(before);
  });
});
