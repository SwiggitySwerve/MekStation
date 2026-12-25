/**
 * Post-Battle Report Derivation
 *
 * Pure function that walks the session event log and derives the
 * after-action report (per-unit damage dealt/received, kills, heat
 * problems, MVP nomination). Schema is versioned so Phase 3 campaign
 * integration can extend it without losing stored Phase 1 records.
 */

import type {
  GameSide,
  IGameCreatedPayload,
  IGameEndedPayload,
  IGameEvent,
  IGameSession,
  IPhysicalAttackResolvedPayload,
  IShutdownCheckPayload,
} from '@/types/gameplay';
import type { BattleResult } from '@/types/gameplay/BattleResult';

import { GameEventType } from '@/types/gameplay';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { missionResult } from '@/utils/gameplay/objectives/battleMissionText';
import { crippleThreshold } from '@/utils/gameplay/objectives/crippleCondition';
import { recordedCustomVictory } from '@/utils/gameplay/objectives/customVictory';
import { isRetreatVictory } from '@/utils/gameplay/objectives/retreatVictory';

import { strikesNobody } from './chainWhipHold';
import { projectUnitPerformances } from './combatStatistics';

/** Schema version literal -- bump on breaking changes to the report. */
type PostBattleReportVersion = 1;

/**
 * Runtime constant carrying the current schema version. Persistence
 * layer + API routes compare against this value to reject stored
 * reports authored under a different version per spec scenarios
 * "Unversioned report rejected on read" and "Unknown-version report
 * rejected on read".
 */
export const POST_BATTLE_REPORT_VERSION: PostBattleReportVersion = 1;

/**
 * Per-unit summary captured in the after-action report.
 */
export interface IUnitReport {
  readonly unitId: string;
  readonly side: GameSide;
  readonly designation: string;
  readonly damageDealt: number;
  readonly damageReceived: number;
  readonly kills: number;
  /**
   * Per add-victory-and-post-battle-summary design D3: count of
   * ShutdownCheck events for this unit during the match. Each
   * shutdown check fires when post-event heat required an
   * avoid-shutdown PSR (or a forced shutdown).
   */
  readonly heatProblems: number;
  /** Count of physical attacks declared by this unit. */
  readonly physicalAttacks: number;
  /** XP integration is Phase 3 -- placeholder flag for the UI. */
  readonly xpPending: true;
}

export interface IPostBattleReport {
  readonly version: PostBattleReportVersion;
  readonly matchId: string;
  readonly winner: GameSide | 'draw';
  readonly reason:
    | 'destruction'
    | 'concede'
    | 'turn_limit'
    | 'objective'
    | 'aborted';
  readonly turnCount: number;
  readonly units: readonly IUnitReport[];
  /** MVP unit id; null when no damage was dealt by the winner. */
  readonly mvpUnitId: string | null;
  /** Full event log so the screen can render a collapsible feed. */
  readonly log: readonly IGameEvent[];
}

/**
 * Per task 8 + design D6: MVP picker with deterministic tie-break.
 * Final tie-break is lexicographic unitId so duplicate-chassis sides
 * (two Atlas AS7-D) pick a stable winner regardless of input order.
 */
function pickMvp(
  units: readonly IUnitReport[],
  winner: GameSide | 'draw',
): string | null {
  if (winner === 'draw') return null;
  const candidates = units
    .filter((u) => u.side === winner && u.damageDealt > 0)
    .slice()
    .sort((a, b) => {
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      if (a.damageReceived !== b.damageReceived) {
        return a.damageReceived - b.damageReceived;
      }
      const designationCompare = a.designation.localeCompare(b.designation);
      if (designationCompare !== 0) return designationCompare;
      return a.unitId.localeCompare(b.unitId);
    });
  return candidates[0]?.unitId ?? null;
}

/**
 * Derive the post-battle report from a session.
 */
export function derivePostBattleReport(
  session: IGameSession,
): IPostBattleReport {
  const reports = new Map<string, IUnitReport>();
  const performances = projectUnitPerformances(session.events);
  for (const unit of session.units) {
    const performance = performances.get(unit.id);
    reports.set(unit.id, {
      unitId: unit.id,
      side: unit.side,
      designation: unit.name,
      damageDealt: performance?.damageDealt ?? 0,
      damageReceived: performance?.damageReceived ?? 0,
      kills: performance?.kills ?? 0,
      heatProblems: 0,
      physicalAttacks: 0,
      xpPending: true,
    });
  }

  for (const event of session.events) {
    if (event.type === GameEventType.ShutdownCheck) {
      const p = event.payload as IShutdownCheckPayload;
      const unit = reports.get(p.unitId);
      if (unit) {
        reports.set(p.unitId, {
          ...unit,
          heatProblems: unit.heatProblems + 1,
        });
      }
      continue;
    }
    if (event.type === GameEventType.PhysicalAttackResolved) {
      const p = event.payload as IPhysicalAttackResolvedPayload;
      const attacker = reports.get(p.attackerId);
      if (attacker && !strikesNobody(p)) {
        reports.set(p.attackerId, {
          ...attacker,
          physicalAttacks: attacker.physicalAttacks + 1,
        });
      }
      continue;
    }
  }

  const ended = session.events.find((e) => e.type === GameEventType.GameEnded);
  const endedPayload = ended?.payload as IGameEndedPayload | undefined;
  const winner = endedPayload?.winner ?? 'draw';
  const reason = endedPayload?.reason ?? 'destruction';

  const unitReports = Array.from(reports.values());
  const mvpUnitId = pickMvp(unitReports, winner);

  return {
    version: 1,
    matchId: session.id,
    winner,
    reason,
    turnCount: session.currentState.turn,
    units: unitReports,
    mvpUnitId,
    log: session.events,
  };
}

type EndedReport = Pick<IPostBattleReport, 'reason' | 'winner' | 'log'>;

/** How the battle's own objective ended it; null when the plain reason says it. */
export function crippleEndLabel(
  report: EndedReport,
  result: BattleResult = 'victory',
): string | null {
  const opening = report.log.find((e) => e.type === GameEventType.GameCreated)
    ?.payload as IGameCreatedPayload | undefined;
  if (report.reason === 'objective' && opening?.mission)
    return missionResult(
      opening.mission,
      report.winner,
      // The reader's own result says which side they were on.
      report.winner === 'draw' ||
        (`${report.winner}` === 'player') === (result === 'victory')
        ? 'player'
        : 'opponent',
    ).label;
  if (
    report.reason !== 'objective' ||
    Object.keys(opening?.objectives ?? {}).length > 0
  )
    return null;
  if (isRetreatVictory(opening?.config?.victoryConditions)) {
    if (report.winner === 'draw') return 'Both Forces Withdrew';
    return result === 'defeat' ? 'Your Force Withdrew' : 'Enemy Force Withdrew';
  }
  if (recordedCustomVictory(opening?.config?.victoryConditions)) {
    if (report.winner === 'draw') return 'Declared a Draw';
    return result === 'defeat'
      ? 'Custom Objective Not Met'
      : 'Custom Objective Met';
  }
  if (crippleThreshold(opening?.config?.victoryConditions) === undefined)
    return null;
  if (report.winner === 'draw') return 'Both Forces Crippled';
  return result === 'defeat' ? 'Your Force Crippled' : 'Enemy Force Crippled';
}

/** With more than two sides no single concession ends the battle. */
export function freeForAllEndLabel(
  report: Pick<IPostBattleReport, 'reason' | 'units'>,
): string | null {
  return report.reason === 'concede' && isFreeForAll(battleSides(report.units))
    ? DESTRUCTION_LABEL.victory
    : null;
}

/** The result line of a whole report. */
export function battleEndLabel(
  report: EndedReport & Pick<IPostBattleReport, 'units'>,
  result: BattleResult = 'victory',
): string {
  return (
    crippleEndLabel(report, result) ??
    freeForAllEndLabel(report) ??
    victoryReasonLabel(report.reason, result)
  );
}

/**
 * False for a battle saved while damage carried into the next location was
 * counted again and the last shooter got every kill. Its stored numbers stay
 * as they are; the screen says they were counted differently.
 */
export function reportUsesCurrentCounting(
  report: Pick<IPostBattleReport, 'units' | 'log'>,
): boolean {
  const performances = projectUnitPerformances(report.log);
  return report.units.every((unit) => {
    const now = performances.get(unit.unitId);
    return (
      unit.damageDealt === (now?.damageDealt ?? 0) &&
      unit.damageReceived === (now?.damageReceived ?? 0) &&
      unit.kills === (now?.kills ?? 0)
    );
  });
}

/** Units also leave a battle by retreating, so a loser's need not be wrecks. */
const DESTRUCTION_LABEL: Readonly<Record<BattleResult, string>> = {
  victory: 'Last side standing',
  defeat: 'Your side has no units left',
  draw: 'No units left on either side',
};

/** Why the battle ended, in words that fit the reader's own result. */
export function victoryReasonLabel(
  reason: IPostBattleReport['reason'],
  result: BattleResult = 'victory',
): string {
  switch (reason) {
    case 'destruction':
      return DESTRUCTION_LABEL[result];
    case 'concede':
      return result === 'defeat' ? 'You conceded' : 'Opponent conceded';
    case 'turn_limit':
      return 'Turn limit reached';
    case 'objective':
      return 'Objective complete';
    default:
      return reason;
  }
}
