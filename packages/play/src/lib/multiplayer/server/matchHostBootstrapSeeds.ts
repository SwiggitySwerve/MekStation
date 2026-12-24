import type { IAdaptedUnit } from '@/engine/types';
import type {
  GameSide,
  IGameConfig,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { detachCustomCombatSnapshot } from '@/engine/InteractiveSession.recovery';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { projectSkirmishPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import { itemAt } from '@/utils/indexed';

import type { IMatchUnitBootstrapEntry } from './IMatchStore';

/**
 * Validate and defensively clone server-host environmental conditions through
 * the strict `GameCreated` replay schema owner (`environmentalConditionsSchema`).
 * Fails closed on unknown keys, invalid enum values, or non-finite gravity.
 */
export function parseBootstrapEnvironmentalConditions(
  conditions: IGameConfig['environmentalConditions'] | undefined,
): IGameConfig['environmentalConditions'] | undefined {
  if (conditions === undefined) {
    return undefined;
  }
  const parsed = environmentalConditionsSchema.safeParse(conditions);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TypeError(
      `Invalid bootstrap environmentalConditions: ${details}`,
    );
  }
  return { ...parsed.data };
}

/**
 * Build the base `IGameUnit` record from a durable bootstrap entry and its
 * runtime-adapted unit before combat-seed projection.
 */
function buildBaseHostGameUnit(
  entry: IMatchUnitBootstrapEntry,
  side: GameSide,
  adapted: IAdaptedUnit,
  optionalRules: readonly string[],
): IGameUnit {
  return {
    id: entry.unitId,
    name: entry.name ?? adapted.id,
    side,
    unitRef: entry.unitRef,
    pilotRef: entry.pilotRef ?? `${entry.unitId}-pilot`,
    gunnery: entry.gunnery ?? 4,
    piloting: entry.piloting ?? 5,
    ...projectSkirmishPilotAbilities(entry, optionalRules),
    ...(adapted.customUnitDefinition
      ? {
          customUnitDefinition: detachCustomCombatSnapshot(
            adapted.customUnitDefinition,
          ),
        }
      : {}),
  };
}

/**
 * Build a fully seeded host `IGameUnit` from a durable bootstrap entry and its
 * adapted unit so `IMatchHostBootstrap.gameUnits` preserves represented unit
 * type, family initialization, and canonical mounted weapon locations before
 * session construction.
 */
export function buildHostGameUnitFromAdapted(
  entry: IMatchUnitBootstrapEntry,
  side: GameSide,
  adapted: IAdaptedUnit,
  optionalRules: readonly string[],
): IGameUnit {
  const base = buildBaseHostGameUnit(entry, side, adapted, optionalRules);
  return itemAt(gameUnitsWithAdaptedCombatSeeds([base], [adapted], []), 0);
}
