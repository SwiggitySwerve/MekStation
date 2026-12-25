/**
 * useCommandRegistry — merged phase-filtered command list for the
 * tactical action dock.
 *
 * This hook is the single entry point; downstream surfaces filter the
 * returned list (by category, by target-shape) but never construct
 * commands directly.
 *
 * Wave 7.0 gate 4 — command dispatch binds to `activeUnitId`, NOT
 * `selectedUnitId`. The MegaMek PR #5540 / #5573 firing-arc regression
 * happened because that upstream cross-coupled the two; here they
 * stay independent fields on the shell state.
 */

import { useMemo } from 'react';

import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import {
  filterCommandsByPhase,
  type ITacticalCommand,
  type ITacticalCommandContext,
} from '@/types/gameplay';

import { buildFacingCommands } from './commands/facingCommands';
import { buildGmReferralCommands } from './commands/gmReferralCommands';
import { buildHeatEndCommands } from './commands/heatEndCommands';
import { buildMovementCommands } from './commands/movementCommands';
import { buildPhysicalAttackCommands } from './commands/physicalAttackCommands';
import { buildUtilityCommands } from './commands/utilityCommands';
import { buildWeaponAttackCommands } from './commands/weaponAttackCommands';

/**
 * The command context, plus whether the acting unit is a platoon, a squad or a
 * ProtoMech, and whether it is an aircraft in the air.
 */
export type ICommandRegistryContext = ITacticalCommandContext & {
  readonly activeUnitSmallKind?: 'platoon' | 'squad' | 'proto';
  readonly activeUnitInFlight?: boolean;
};

/** Posture orders, which neither people on foot nor ProtoMechs have. */
const POSTURES: ReadonlySet<string> = new Set([
  'movement.stand',
  'movement.goProne',
  'movement.hullDown',
]);

/** Of the physical attacks, a platoon or squad keeps only the vibro-claw and
 * the gas attacks; a ProtoMech has its frenzy. */
function isForSmallUnit(
  id: string,
  kind: NonNullable<ICommandRegistryContext['activeUnitSmallKind']>,
): boolean {
  if (POSTURES.has(id)) return false;
  if (kind === 'proto')
    return id === 'physical.frenzy' || !id.startsWith('physical.');
  if (id.startsWith('physical.'))
    return [
      'physical.vibro-claw',
      'physical.toxin-gas',
      'physical.pheromone-gas',
    ].includes(id);
  return id !== 'facing.torso-twist';
}

/**
 * Build the full command set for the given context + shell mode.
 *
 * The result is phase-filtered (commands whose `phaseConstraints` do
 * not include the current phase are excluded entirely) AND mode-
 * filtered (GM commands are excluded unless `shellMode === 'gm'`).
 * Disabled-with-reason commands stay in the result so consumers can
 * render the explanatory tooltip per the spec.
 *
 * Pure function with respect to its inputs — used by both the hook
 * and unit tests.
 */
export function buildCommandRegistry(
  ctx: ICommandRegistryContext,
  shellMode: ShellMode,
): readonly ITacticalCommand[] {
  const families: ITacticalCommand[] = [
    ...buildMovementCommands(ctx),
    ...buildFacingCommands(ctx),
    ...buildWeaponAttackCommands(ctx),
    ...buildPhysicalAttackCommands(ctx),
    ...buildHeatEndCommands(),
    ...buildUtilityCommands(),
  ];

  if (shellMode === 'gm') {
    families.push(...buildGmReferralCommands());
  }

  // A unit that may be started up is shut down: it cannot move or turn. An
  // aircraft in flight moves and turns by its flight orders only.
  const noGroundMoves =
    ctx.activeUnitInFlight || ctx.activeUnitOrders?.includes('start-up');
  return filterCommandsByPhase(families, ctx.phase).filter(
    ({ id, category }) =>
      (!ctx.activeUnitSmallKind ||
        isForSmallUnit(id, ctx.activeUnitSmallKind)) &&
      (!noGroundMoves ||
        (category !== 'movement' && !id.startsWith('facing.rotate'))),
  );
}

/**
 * React hook wrapper for `buildCommandRegistry`. Memoised on the
 * full context shape + shell mode so the dock re-renders only when one
 * of those signals changes.
 */
export function useCommandRegistry(
  ctx: ICommandRegistryContext,
  shellMode: ShellMode,
): readonly ITacticalCommand[] {
  // ctx is intentionally exploded — the dependency array tracks the
  // value identity of each field, not the wrapping object, so callers
  // can pass a fresh ctx each render without triggering churn.
  /* eslint-disable react-hooks/exhaustive-deps */
  const memoised = useMemo(
    () => buildCommandRegistry(ctx, shellMode),
    [
      ctx.activeUnitId,
      ctx.movementComposerActive,
      ctx.attackComposerActive,
      ctx.selectedUnitId,
      ctx.targetUnitId,
      ctx.hoveredHex?.q,
      ctx.hoveredHex?.r,
      ctx.phase,
      ctx.canAct,
      ctx.activeUnitConversionMode,
      ctx.activeUnitVehicleMotionType,
      ctx.activeUnitVehicleAltitude,
      ctx.activeUnitInfantryAltitude,
      ctx.activeUnitAltitudeMpSpent,
      ctx.activeUnitLandingHexFull,
      ctx.activeUnitProtoGlider,
      ctx.activeUnitProtoAltitude,
      ctx.activeUnitLamAirMekAltitude,
      ctx.activeUnitTerrain,
      ctx.activeUnitElevation,
      ctx.activeUnitInfantryMounted,
      ctx.activeUnitInfantryMountHeight,
      ctx.activeUnitCanClearTurretJam,
      ctx.activeUnitWeaponJams,
      ctx.activeUnitStealthArmorOrder,
      ctx.activeUnitEquipmentOrders,
      ctx.activeUnitOrders,
      ctx.activeUnitSmallKind,
      ctx.activeUnitInFlight,
      ctx.movementCapability?.unitHeight,
      ctx.movementCapability?.unitHeightProfile?.kind,
      ctx.movementCapability?.unitHeightProfile?.kind === 'infantry_mount'
        ? ctx.movementCapability.unitHeightProfile.mountedHeight
        : undefined,
      shellMode,
    ],
  );
  /* eslint-enable react-hooks/exhaustive-deps */
  return memoised;
}

/**
 * Filter helper — commands for a friendly unit: everything that is not
 * flagged `targetsEnemy`.
 */
export function filterCommandsForFriendlyToken(
  commands: readonly ITacticalCommand[],
): readonly ITacticalCommand[] {
  return commands.filter((c) => !c.targetsEnemy);
}

/**
 * Filter helper — commands for an enemy unit: only those flagged
 * `targetsEnemy`.
 */
export function filterCommandsForEnemyToken(
  commands: readonly ITacticalCommand[],
): readonly ITacticalCommand[] {
  return commands.filter((c) => c.targetsEnemy === true);
}

/**
 * Filter helper — commands for a hex: only those flagged `targetsHex`.
 */
export function filterCommandsForHex(
  commands: readonly ITacticalCommand[],
): readonly ITacticalCommand[] {
  return commands.filter((c) => c.targetsHex === true);
}

/**
 * Group commands by category — the action dock's render structure.
 * Returns categories in a stable order so the visual grouping is
 * predictable.
 */
export function groupCommandsByCategory(
  commands: readonly ITacticalCommand[],
): ReadonlyArray<{
  readonly category: ITacticalCommand['category'];
  readonly commands: readonly ITacticalCommand[];
}> {
  const order: ReadonlyArray<ITacticalCommand['category']> = [
    'movement',
    'facing',
    'weapon',
    'physical',
    'heat-end',
    'utility',
    'gm',
  ];
  return order
    .map((category) => ({
      category,
      commands: commands.filter((c) => c.category === category),
    }))
    .filter((g) => g.commands.length > 0);
}
