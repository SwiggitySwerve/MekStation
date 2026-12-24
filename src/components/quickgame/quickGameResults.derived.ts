import type { IGameOutcome, ICombatStats } from '@/lib/battle-session';
import type { IDamageAssessment } from '@/lib/battle-session/DamageCalculator';
import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type {
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame/QuickGameInterfaces';
import type { BattleState } from '@/types/simulation/BattleState';
import type { UnitStanding } from '@/utils/gameplay/unitOperability';

import { projectRecordSheetLocations } from '@/components/gameplay/recordSheetLiveFacts';
import {
  calculateCombatStats,
  calculateGameOutcome,
  assessUnitDamage,
} from '@/lib/battle-session';
import { GameEventType, GameSide } from '@/types/gameplay';
import { sumLocationValues } from '@/types/gameplay/CombatLocationHelpers';
import { calculateForceTotals } from '@/types/quickgame/QuickGameInterfaces';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { getUnitLifecycle } from '@/utils/gameplay/unitOperability';

export interface QuickGameUnitRow {
  readonly unit: IQuickGameUnit;
  readonly forceType: 'player' | 'opponent';
}

/**
 * A unit's end-of-battle condition. `standing` says whether it is still on
 * the field, left the battle (retreat or ejection) or was destroyed; the
 * damage bucket never overrides it. `damage` is null when no valid
 * construction maxima reached the results, so nothing reads as 100%.
 */
export interface IQuickGameUnitCondition {
  readonly standing: UnitStanding;
  readonly damage: IDamageAssessment | null;
}

/** Destroyed, including a unit destroyed after it left the battle. */
export function isWreckedCondition(
  condition: IQuickGameUnitCondition,
): boolean {
  const { standing } = condition;
  return (
    standing.kind === 'destroyed' ||
    (standing.kind === 'exited' && standing.destroyed)
  );
}

export interface QuickGameResultsViewModel {
  readonly outcome: IGameOutcome | null;
  readonly combatStats: ICombatStats | null;
  readonly battleState: BattleState | null;
  readonly unitConditions: ReadonlyMap<string, IQuickGameUnitCondition>;
  readonly allUnits: readonly QuickGameUnitRow[];
  readonly damageUnits: readonly IQuickGameUnit[];
}

export function buildReplayLibraryPayload(game: IQuickGameInstance): string {
  return JSON.stringify({
    gameId: replayRequestGameId(game),
    events: game.events.map((event) => prepareEventForSerialization(event)),
    winner: game.winner,
    aiVariant: game.scenarioConfig.enemyFaction ?? '',
    bvTotal: calculateForceTotals(listQuickGameUnits(game)).totalBV,
  });
}

/** Published history admits a rules-bearing opening only under its own
 * battle id, which differs from the Quick Game wrapper id. Legacy history
 * without such an opening keeps the wrapper id it was saved under, as does
 * malformed history, which the event serializer then refuses on its own. */
function replayRequestGameId(game: IQuickGameInstance): string {
  const first = game.events[0];
  return first?.type === GameEventType.GameCreated &&
    recordsHouseRules(first.payload)
    ? first.gameId
    : game.id;
}

/** Restored history is untyped JSON; read the opening without trusting it. */
function recordsHouseRules(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false;
  if (!('config' in payload)) return false;
  const { config } = payload;
  return (
    typeof config === 'object' &&
    config !== null &&
    'houseRules' in config &&
    Boolean(config.houseRules)
  );
}

export function deriveQuickGameResults(
  session: IGameSession | null,
  game: IQuickGameInstance | null,
): QuickGameResultsViewModel {
  const damageUnits = listQuickGameUnits(game);

  return {
    outcome: deriveOutcome(session, game),
    combatStats: deriveCombatStats(session),
    battleState: deriveBattleState(session, game, damageUnits),
    unitConditions: deriveUnitConditions(session, game, damageUnits),
    allUnits: listUnitRows(game),
    damageUnits,
  };
}

function deriveOutcome(
  session: IGameSession | null,
  game: IQuickGameInstance | null,
): IGameOutcome | null {
  if (!session || !game) return null;

  return calculateGameOutcome({
    state: session.currentState,
    events: session.events,
    config: session.config,
    startedAt: game.startedAt,
    endedAt: game.endedAt ?? new Date().toISOString(),
  });
}

function deriveCombatStats(session: IGameSession | null): ICombatStats | null {
  if (!session) return null;

  return calculateCombatStats(session.events, session.currentState.units);
}

function deriveBattleState(
  session: IGameSession | null,
  game: IQuickGameInstance | null,
  allQuickUnits: readonly IQuickGameUnit[],
): BattleState | null {
  if (!session || !game) return null;

  const playerUnitIds = new Set(
    game.playerForce.units.map((unit) => unit.instanceId),
  );

  return {
    units: allQuickUnits.map((unit) => {
      const unitState = session.currentState.units[unit.instanceId];

      return {
        id: unitState?.id ?? unit.instanceId,
        name: unit.name,
        side: playerUnitIds.has(unit.instanceId)
          ? GameSide.Player
          : GameSide.Opponent,
        bv: unit.bv,
        weaponIds: [],
        // A unit that started damaged counts only what this battle took.
        initialArmor:
          session.units.find((recorded) => recorded.id === unit.instanceId)
            ?.campaignCondition?.armor ?? unit.maxArmor,
        initialStructure: unit.maxStructure,
      };
    }),
  };
}

function deriveUnitConditions(
  session: IGameSession | null,
  game: IQuickGameInstance | null,
  allQuickUnits: readonly IQuickGameUnit[],
): ReadonlyMap<string, IQuickGameUnitCondition> {
  const map = new Map<string, IQuickGameUnitCondition>();
  if (!session || !game) return map;

  const sessionUnits = Object.values(session.currentState.units);

  for (const quickUnit of allQuickUnits) {
    const unitState = sessionUnits.find(
      (unit) =>
        unit.id === quickUnit.instanceId || unit.id === quickUnit.sourceUnitId,
    );
    if (!unitState) continue;

    const recorded = session.units.find((unit) => unit.id === unitState.id);
    // Damage counts from what the unit started the battle with.
    const recordedArmor =
      recorded?.campaignCondition?.armor ?? recorded?.armorByLocation;
    const recordedStructure = recorded?.structureByLocation;
    const damage =
      hasEntries(recordedArmor) && hasEntries(recordedStructure)
        ? assessAgainstMaxima(unitState, recordedArmor, recordedStructure)
        : assessAgainstMaxima(
            unitState,
            quickUnit.maxArmor,
            quickUnit.maxStructure,
          );
    map.set(quickUnit.instanceId, {
      standing: getUnitLifecycle(unitState).standing,
      damage,
    });
  }

  return map;
}

function hasEntries(
  values: Readonly<Record<string, number>> | undefined,
): values is Readonly<Record<string, number>> {
  return values !== undefined && Object.keys(values).length > 0;
}

/**
 * Damage measured against construction maxima, or null when they cannot be
 * trusted. Locations and rear armor come from the record sheet's projection,
 * so the keys match live state. Maxima whose keys the projection does not
 * cover (demo short keys such as `ct`) are refused rather than partly read,
 * and a location with a maximum but no live value is unknown, not full.
 */
function assessAgainstMaxima(
  state: IUnitGameState,
  maxArmor: Readonly<Record<string, number>>,
  maxStructure: Readonly<Record<string, number>>,
): IDamageAssessment | null {
  // Damage here is read from the 'Mech location fields, which a unit with its
  // own combat state does not keep up to date.
  if (state.combatState) return null;
  const projection = projectRecordSheetLocations(
    state,
    { ...maxArmor },
    { ...maxStructure },
  );
  if (projection.status !== 'available') return null;

  const armorMax: Record<string, number> = {};
  const structureMax: Record<string, number> = {};
  for (const row of projection.rows) {
    armorMax[row.location] = row.maxArmor;
    if (row.maxStructure !== undefined)
      structureMax[row.location] = row.maxStructure;
    if (row.maxRearArmor !== undefined) {
      armorMax[`${row.location}_rear`] = row.maxRearArmor;
    }
  }

  if (!isCoveredBy(maxArmor, armorMax)) return null;
  if (!isCoveredBy(maxStructure, structureMax)) return null;
  if (sumLocationValues(armorMax) <= 0 || sumLocationValues(structureMax) <= 0)
    return null;
  if (!hasLiveValues(state.armor, armorMax)) return null;
  if (!hasLiveValues(state.structure, structureMax)) return null;

  return assessUnitDamage(state, armorMax, structureMax);
}

/** Every recorded maximum is a finite count the projection read by its key. */
function isCoveredBy(
  maxima: Readonly<Record<string, number>>,
  projected: Readonly<Record<string, number>>,
): boolean {
  return Object.entries(maxima).every(
    ([location, value]) =>
      Number.isFinite(value) &&
      value >= 0 &&
      (value === 0 || projected[location] === value),
  );
}

function hasLiveValues(
  current: Readonly<Record<string, number>>,
  maxima: Readonly<Record<string, number>>,
): boolean {
  return Object.entries(maxima).every(
    ([location, max]) => max === 0 || Number.isFinite(current[location]),
  );
}

function listQuickGameUnits(
  game: IQuickGameInstance | null,
): readonly IQuickGameUnit[] {
  if (!game) return [];

  return [...game.playerForce.units, ...(game.opponentForce?.units ?? [])];
}

function listUnitRows(
  game: IQuickGameInstance | null,
): readonly QuickGameUnitRow[] {
  if (!game) return [];

  return [
    ...game.playerForce.units.map((unit) => ({
      unit,
      forceType: 'player' as const,
    })),
    ...(game.opponentForce?.units.map((unit) => ({
      unit,
      forceType: 'opponent' as const,
    })) ?? []),
  ];
}
