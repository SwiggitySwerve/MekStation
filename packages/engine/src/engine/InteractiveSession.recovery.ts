import type {
  AssignedDesignRequest,
  AssignedDesignResult,
  IAssignedCatalogUnit,
} from '@/types/campaign/AssignedDesign';
import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import type {
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import {
  recordedCustomCombatSnapshotSchema,
  snapshotRefError,
} from '@/types/contracts/CustomCombatSnapshot';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { loadTogether } from '@/utils/loadTogether';
import { logger } from '@/utils/logger';

import type {
  CustomUnitDefinitionReader,
  IAdaptedUnit,
  IAdaptUnitOptions,
} from './types';

/**
 * Injected construction authority. Server callers pass
 * `readServerCustomCombatDefinition`; browser callers may omit it so
 * Core's adapter can use its API default.
 */
export type ReadCustomCombatDefinition = CustomUnitDefinitionReader;

/**
 * Validate a PRESENT recorded snapshot with the strict schema. Unknown
 * nested construction keys fail closed; this must not project/strip.
 * Identity is the source `unitRef`, never the game-instance id.
 */
export function requireRecordedCustomCombatSnapshot(
  payload: unknown,
  unitRef: string,
): CustomCombatSnapshot {
  if (!isCustomCombatReference(unitRef)) {
    throw new Error(
      'Recorded custom construction requires a custom unit reference',
    );
  }
  const parsed = recordedCustomCombatSnapshotSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(
      `Recorded custom construction snapshot is invalid for unitRef '${unitRef}'`,
    );
  }
  const error = snapshotRefError(parsed.data, unitRef);
  if (error) {
    throw new Error(
      `Recorded custom construction ${error} mismatch: snapshot id '${parsed.data.id}', unitRef '${unitRef}'`,
    );
  }
  return parsed.data;
}

export function detachCustomCombatSnapshot(
  snapshot: CustomCombatSnapshot,
): CustomCombatSnapshot {
  return recordedCustomCombatSnapshotSchema.parse(
    JSON.parse(JSON.stringify(snapshot)) as unknown,
  );
}

function snapshotOnlyReader(
  snapshot: CustomCombatSnapshot,
): ReadCustomCombatDefinition {
  return (unitId) => (unitId === snapshot.id ? snapshot : null);
}

/**
 * Copy a detached validated construction onto GameCreated units. Launch
 * records the snapshot that adaptation already accepted; recovery later
 * prefers this copy over the mutable library.
 */
export function recordedCustomCombatSnapshotPatch(
  unit: IGameUnit,
  adapted: IAdaptedUnit,
): Pick<IGameUnit, 'customUnitDefinition'> | null {
  const payload = adapted.customUnitDefinition ?? unit.customUnitDefinition;
  if (payload === undefined) {
    return null;
  }
  return {
    customUnitDefinition: detachCustomCombatSnapshot(
      requireRecordedCustomCombatSnapshot(payload, unit.unitRef),
    ),
  };
}

/**
 * Ensure custom units carry a detached snapshot before GameCreated.
 * Present invalid snapshots refuse. Missing custom snapshots resolve
 * injected authority only; missing/invalid custom never silently skip.
 */
export async function attachRecordedCustomCombatSnapshots(
  units: readonly IGameUnit[],
  readCustom?: ReadCustomCombatDefinition,
): Promise<readonly IGameUnit[]> {
  const recorded: IGameUnit[] = [];
  for (const unit of units) {
    recorded.push(await attachRecordedCustomCombatSnapshot(unit, readCustom));
  }
  return recorded;
}

async function attachRecordedCustomCombatSnapshot(
  unit: IGameUnit,
  readCustom?: ReadCustomCombatDefinition,
): Promise<IGameUnit> {
  if (unit.customUnitDefinition !== undefined) {
    return {
      ...unit,
      customUnitDefinition: detachCustomCombatSnapshot(
        requireRecordedCustomCombatSnapshot(
          unit.customUnitDefinition,
          unit.unitRef,
        ),
      ),
    };
  }
  if (!isCustomCombatReference(unit.unitRef)) {
    return unit;
  }
  if (readCustom === undefined) {
    throw new Error(
      `Custom unit '${unit.id}' (unitRef '${unit.unitRef}') has no recorded snapshot and no authoritative definition reader`,
    );
  }
  const live = await readCustom(parseUnitReference(unit.unitRef).id);
  if (live === null) {
    throw new Error(
      `Custom unit '${unit.id}' (unitRef '${unit.unitRef}') has no recorded snapshot and no authoritative definition`,
    );
  }
  return {
    ...unit,
    customUnitDefinition: detachCustomCombatSnapshot(
      requireRecordedCustomCombatSnapshot(live, unit.unitRef),
    ),
  };
}

export { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

/**
 * Reads one roster unit's assigned copy. The browser default asks the
 * server (`fetchAssignedDesign`); an offline verifier injects a reader over
 * the campaign handle it was given.
 */
type ReadAssignedCatalogDesign = (
  campaignId: string,
  unit: AssignedDesignRequest,
) => AssignedDesignResult | Promise<AssignedDesignResult>;

/**
 * The browser's assigned built-ins, adapted from their copies and keyed by
 * session slot. Every listed slot must exist once, name the slot's own
 * catalog ref, and read back as a bound canonical copy with the recorded
 * digest; anything else throws. Nothing here reads today's catalog.
 */
export async function adaptAssignedCatalogUnits(
  session: IGameSession,
  assignments: readonly IAssignedCatalogUnit[],
  readAssigned: ReadAssignedCatalogDesign = fetchAssignedDesign,
): Promise<ReadonlyMap<string, IAdaptedUnit>> {
  // The adapter brings the equipment catalog, so pages fetch it to recover a battle.
  const { adaptAssignedConstruction } =
    await import('./adapters/adaptAssignedDesign');
  const campaignId = session.config.campaignId;
  if (!campaignId || !Array.isArray(assignments) || assignments.length === 0)
    throw new Error('Missing campaign identity for assigned design recovery.');
  const asked = new Set<string>();
  const adapted = await loadTogether(
    assignments,
    async ({ sessionUnitId, unit, digest }) => {
      const slot = session.units.find((entry) => entry.id === sessionUnitId);
      if (
        !slot ||
        asked.has(sessionUnitId) ||
        slot.unitRef !== unit.unitRef ||
        isCustomCombatReference(slot.unitRef) ||
        slot.customUnitDefinition !== undefined
      )
        throw new Error(`Invalid assigned design for ${sessionUnitId}.`);
      asked.add(sessionUnitId);
      const copy = await readAssigned(campaignId, { ...unit, digest });
      if (
        copy.kind !== 'bound' ||
        copy.unitSource !== 'canonical' ||
        copy.digest !== digest
      )
        throw new Error(
          `Cannot verify the assigned design for ${sessionUnitId}.`,
        );
      return {
        ...adaptAssignedConstruction(slot.unitRef, copy, {
          side: slot.side,
          secret: session.config.fogOfWar,
        }),
        id: sessionUnitId,
      };
    },
  );
  return new Map(adapted.map((unit) => [unit.id, unit]));
}

export async function deriveAdaptedUnitsFromSession(
  session: IGameSession,
  readCustom?: ReadCustomCombatDefinition,
  assignments?: readonly IAssignedCatalogUnit[],
  readAssigned: ReadAssignedCatalogDesign = fetchAssignedDesign,
): Promise<IAdaptedUnit[]> {
  const assigned =
    assignments === undefined
      ? new Map<string, IAdaptedUnit>()
      : await adaptAssignedCatalogUnits(session, assignments, readAssigned);
  const adapted = await loadTogether(session.units, async (gameUnit) => {
    const adaptedUnit =
      assigned.get(gameUnit.id) ??
      (await adaptRecoveredGameUnit(
        gameUnit,
        session.config.fogOfWar,
        readCustom,
      ));
    return adaptedUnit && { ...adaptedUnit, id: gameUnit.id };
  });
  return adapted.filter((unit) => unit !== null);
}

async function adaptRecoveredGameUnit(
  gameUnit: IGameUnit,
  secret = false,
  readCustom?: ReadCustomCombatDefinition,
): Promise<IAdaptedUnit | null> {
  const { adaptUnit } = await import('./adapters/CompendiumAdapter');
  const options: IAdaptUnitOptions = { side: gameUnit.side, secret };
  if (gameUnit.customUnitDefinition !== undefined) {
    const snapshot = requireRecordedCustomCombatSnapshot(
      gameUnit.customUnitDefinition,
      gameUnit.unitRef,
    );
    const adaptedUnit = await adaptUnit(
      gameUnit.unitRef,
      options,
      snapshotOnlyReader(snapshot),
    );
    if (adaptedUnit === null) {
      throw new Error(
        `Custom unit '${gameUnit.id}' (unitRef '${gameUnit.unitRef}') recorded snapshot could not be adapted`,
      );
    }
    return adaptedUnit;
  }

  const adaptedUnit = await adaptUnit(gameUnit.unitRef, options, readCustom);
  if (adaptedUnit !== null) {
    return adaptedUnit;
  }
  if (isCustomCombatReference(gameUnit.unitRef)) {
    throw new Error(
      `Custom unit '${gameUnit.id}' (unitRef '${gameUnit.unitRef}') has no recorded snapshot and no authoritative definition`,
    );
  }
  if (!secret)
    logger.warn(
      `[InteractiveSession.fromSessionAsync] unit '${gameUnit.id}' ` +
        `(unitRef '${gameUnit.unitRef}') not found in the canonical ` +
        `catalog - skipping. The recovered host will not have adapted ` +
        `state for this unit and any action targeting it will fail.`,
    );
  return null;
}
