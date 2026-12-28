/**
 * AttackIntentComposer — pure view-model builders (change
 * `attack-phase-intent-composer`, phase 2).
 *
 * Every function here is a pure derivation from the stored
 * `IAttackIntentState` + `IAttackComposerContext`, so the palette / ledger
 * / resolver components stay dumb and the models are unit-testable
 * without React. Rules values are consumed verbatim:
 *   - toggle legality → `deriveWeaponLegalityForTarget` (phase 1, twist-aware);
 *   - forecast rows → `projectComposerAssignments`;
 *   - threshold chips → `getShutdownTN` / `getAmmoExplosionTN`
 *     (`packages/engine/src/constants/heat.ts`, the heat SSOT);
 *   - ledger totals → `deriveVolleyLedgerTotals` (phase 1).
 */

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type {
  Facing,
  IAttackIntentState,
  IGameSession,
  IGameState,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  HEAT_THRESHOLDS,
  getAmmoExplosionTN,
  getShutdownTN,
} from '@/constants/heat';
import {
  composedWeaponIds,
  firedTargetsOf,
  primaryTargetOf,
  projectComposerAssignments,
  projectFocusedTargetPreview,
} from '@/lib/battle-session/planning/attackForecast';
import {
  assignmentAim,
  selectVolleyGroups,
} from '@/lib/battle-session/planning/attackIntent';
import {
  deriveSecondaryTargetContext,
  deriveVolleyLedgerTotals,
  deriveWeaponLegalityForTarget,
  intentWeaponGeometry,
  type IVolleyLedgerTotals,
} from '@/lib/battle-session/planning/attackIntent.derive';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  AIMED_LOCATIONS,
  type AimedLocation,
} from '@/types/gameplay/CombatLocationTypes';
import { aimableLocations, aimedLocationOf } from '@/utils/gameplay/aimedShots';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import {
  artilleryWeapon,
  mapSheetRangeText,
} from '@/utils/gameplay/artillery/artilleryWeapons';
import { fireModeHeat, shotsOfMode } from '@/utils/gameplay/autocannonModes';
import { callableShots, calledShotCover } from '@/utils/gameplay/calledShots';
import { coolantPodUse } from '@/utils/gameplay/coolantPods';
import {
  primaryTargetLimit,
  techOfficerHeatModifier,
} from '@/utils/gameplay/crewSeats';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import { getTwistedFacing } from '@/utils/gameplay/firingArc';
import { standingHeat } from '@/utils/gameplay/heat';
import {
  isMultiMissileLauncher,
  loadedStatus,
  mmlOutOfIndirectRounds,
} from '@/utils/gameplay/mmlRounds';
import { combatComputerCooling } from '@/utils/gameplay/quirkModifiers';
import { getHotDogHeatTargetNumberModifier } from '@/utils/gameplay/spaModifiers';
import { hasTwoTurrets } from '@/utils/gameplay/vehicleFiringArc';
import {
  turretFacingOf,
  turretMayTurn,
  type VehicleTurret,
} from '@/utils/gameplay/vehicleTurretLifecycle';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';
import { volleyFireBlockedReason } from '@/utils/gameplay/volleyFire';
import {
  resolveWeaponFireMode,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';
import {
  isVehicleTurretMount,
  type torsoTwistRange,
} from '@/utils/gameplay/weaponMountFiringArc';

import type {
  IAimControl,
  IListedWeaponStats,
  IResolverGroupLine,
  IThresholdChip,
  IWeaponPaletteRow,
} from './composer.types';

import {
  recordSheetWeaponLocationLabels,
  recordSheetWorkingHeatSinks,
} from '../recordSheetLiveFacts';
import { unaimedMount } from '../unaimedMount';

function unitName(
  context: IAttackComposerContext,
  unitId: string | null,
): string | null {
  if (!unitId || !context.session) return null;
  return (
    context.session.units.find((unit) => unit.id === unitId)?.name ?? unitId
  );
}

/** The target units the viewer may see; live state never leaks through fog. */
function viewerKnownState(
  context: IAttackComposerContext,
  session: NonNullable<IAttackComposerContext['session']>,
): IGameState {
  return context.viewerTokens
    ? viewerKnownCombatState(session.currentState, context.viewerTokens)
    : session.currentState;
}

function toggleDisabledReason({
  toggleDisabled,
  focusedTargetId,
  blockedReason,
}: {
  readonly toggleDisabled: boolean;
  readonly focusedTargetId: string | null;
  readonly blockedReason?: string;
}): string | undefined {
  // Without a focused target there is nothing to judge the weapon against;
  // the palette gives one instruction instead of repeating it per row.
  if (!toggleDisabled || focusedTargetId === null) return undefined;
  return blockedReason ?? 'Not assignable to this target';
}

function isListedNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * The weapon record's heat, damage and ranges as the record sheet prints
 * them. Missing, non-finite or zero-length range brackets are omitted
 * rather than estimated.
 */
function listedWeaponStats(weapon: IWeaponStatus): IListedWeaponStats | null {
  const heat = isListedNumber(weapon.heat) ? weapon.heat : null;
  const shots = shotsOfMode(weapon.mode);
  const damage = isListedNumber(weapon.damage)
    ? weapon.mode === 'Cluster'
      ? `1 × ${weapon.damage}`
      : shots > 1
        ? `${weapon.damage} × ${shots}`
        : String(weapon.damage)
    : typeof weapon.damage === 'string' && weapon.damage.trim() !== ''
      ? weapon.damage.trim()
      : null;
  const sheets = mapSheetRangeText(weapon.id, weapon.name);
  const { short, medium, long } = weapon.ranges ?? {};
  const ranges =
    !sheets &&
    isListedNumber(short) &&
    isListedNumber(medium) &&
    isListedNumber(long) &&
    long > 0
      ? { short, medium, long }
      : null;
  if (heat === null && damage === null && ranges === null && !sheets)
    return null;
  return { heat, damage, ranges, ...(sheets && { sheets }) };
}

/** An MML fired indirectly reaches farther than with the missiles it has now. */
export function reachesFartherIndirectly(
  { id, name }: IWeaponStatus,
  unit: IUnitGameState,
): boolean {
  return (
    isMultiMissileLauncher(id, name) &&
    !mmlOutOfIndirectRounds(id, name, usableAmmo(unit))
  );
}

/** Why a weapon may not fire together with the rest of the draft, if so. */
export function volleyBlockedReason(
  intent: IAttackIntentState,
  { attackerId, session, unit, weapons }: IAttackComposerContext,
): (weaponId: string) => string | undefined {
  if (!unit || !session) return () => undefined;
  const volley = {
    optionalRules: session.config?.optionalRules,
    declaredWeaponIds: composedWeaponIds(
      intent,
      session,
      attackerId ?? unit.id,
    ),
    roster: weapons,
  };
  return (weaponId) =>
    volleyFireBlockedReason(
      unit,
      weapons.find(({ id }) => id === weaponId) ?? {},
      volley,
    );
}

interface IWeaponPaletteRowBuildContext {
  readonly turrets: readonly ITurretControl[];
  readonly intent: IAttackIntentState;
  readonly context: IAttackComposerContext;
  readonly geometry: ReturnType<typeof intentWeaponGeometry>;
  readonly viewState: IGameState;
  readonly primaryTargetId: string | null;
  readonly assignmentByWeaponId: ReadonlyMap<
    string,
    IAttackIntentState['assignments'][number]
  >;
  readonly legalityByWeaponId: ReadonlyMap<
    string,
    ReturnType<typeof deriveWeaponLegalityForTarget>[number]
  >;
  readonly projection: ReturnType<typeof projectComposerAssignments>;
  readonly preview: ReturnType<typeof projectFocusedTargetPreview>;
}

function buildWeaponPaletteRow(
  weapon: IWeaponStatus,
  rowContext: IWeaponPaletteRowBuildContext,
): IWeaponPaletteRow {
  const { intent, context, geometry, viewState, primaryTargetId } = rowContext;
  const assignment = rowContext.assignmentByWeaponId.get(weapon.id);
  const secondaryContext =
    assignment && assignment.targetId !== primaryTargetId
      ? deriveSecondaryTargetContext(
          intent,
          assignment.targetId,
          geometry.attacker,
          viewState.units[assignment.targetId]?.position ??
            geometry.attacker.position,
          primaryTargetLimit(context.unit!),
          firedTargetsOf(intent, context),
        )
      : undefined;
  const legality = rowContext.legalityByWeaponId.get(weapon.id);
  const forecast = rowContext.projection.forecasts.get(weapon.id);
  // An assigned weapon can always be toggled OFF; blocking applies to
  // assigning toward the focused target (Live Feasibility Gating: block
  // illegal at source, never auto-deselect).
  const togglesOff =
    assignment !== undefined && assignment.targetId === intent.focusedTargetId;
  const automatic = unaimedMount(weapon.id, weapon.name);
  const toggleDisabled =
    automatic !== undefined ||
    (!togglesOff &&
      (intent.focusedTargetId === null || legality?.available !== true));
  const previewForecast =
    assignment === undefined && !toggleDisabled
      ? rowContext.preview.get(weapon.id)
      : undefined;

  const chosenMode = assignment?.mode ?? weapon.mode;
  const mode =
    chosenMode === undefined && rowContext.projection.indirect.has(weapon.id)
      ? 'Indirect'
      : resolveWeaponFireMode(
          weapon.id,
          chosenMode,
          weapon.name,
          context.unit!,
        );
  const target = assignment && viewState.units[assignment.targetId];
  const aimedLocation = aimedLocationOf(
    context.unit!,
    target,
    { ...weapon, mode },
    assignment && assignmentAim(intent, assignment),
  );
  const ammoState = usableAmmo(context.unit);
  return {
    weaponId: weapon.id,
    weaponName: weapon.name,
    location: weapon.location,
    assignedTargetId: assignment?.targetId ?? null,
    assignedTargetName: unitName(context, assignment?.targetId ?? null),
    isSecondaryAssignment: secondaryContext !== undefined,
    secondaryPenalty: secondaryContext
      ? (forecast?.secondaryPenalty ?? null)
      : null,
    finalToHit: forecast?.finalToHit ?? null,
    hitProbability: forecast?.hitProbability ?? null,
    preview: previewForecast
      ? {
          ...previewForecast,
          targetName: unitName(context, intent.focusedTargetId) ?? '',
        }
      : null,
    toggleDisabled,
    toggleDisabledReason:
      automatic?.reason ??
      toggleDisabledReason({
        toggleDisabled,
        focusedTargetId: intent.focusedTargetId,
        blockedReason: turretHint(
          legality?.blockedReason,
          weapon,
          rowContext.turrets,
        ),
      }),
    awaitingTarget:
      !automatic && toggleDisabled && intent.focusedTargetId === null,
    blockedDestinationName:
      !automatic && toggleDisabled && intent.focusedTargetId !== null
        ? (unitName(context, intent.focusedTargetId) ?? undefined)
        : undefined,
    assignmentBlockedReason: turretHint(
      rowContext.projection.blockedReasons.get(weapon.id),
      weapon,
      rowContext.turrets,
    ),
    mode,
    // A cannon shoots at hexes and lobs by itself where it has no sight.
    fireModes:
      artilleryWeapon(weapon.id, weapon.name) ||
      mmlOutOfIndirectRounds(weapon.id, weapon.name, ammoState)
        ? []
        : weaponFireModes(weapon.id, weapon.name, context.unit!),
    aimedAt: aimedLocation
      ? recordSheetWeaponLocationLabels(aimedLocation, target?.isQuad).full
      : null,
    aimOptions: aimOptions(
      aimableLocations(context.unit!, target, { ...weapon, mode }),
      target,
    ),
    callOptions:
      target && context.session
        ? callableShots(
            context.session.config?.optionalRules,
            target,
            calledShotCover(context.grid, context.unit!, target),
          )
        : [],
    // The figures of this shot: the heat of its mode, an MML's loaded missiles.
    listedStats: listedWeaponStats(
      loadedStatus(
        { ...weapon, mode, heat: fireModeHeat(weapon.heat, mode) },
        ammoState,
      ),
    ),
  };
}

/**
 * Build the Weapon Palette rows: identity + assignment + forecast vs the
 * assigned target + toggle legality vs the FOCUSED working target
 * (block-at-source with the rules-backed reason). Without a focused
 * target every toggle is disabled and marked `awaitingTarget` — the
 * reducer would no-op anyway; the palette says why once (D6 target-first).
 */
export function buildWeaponPaletteRows(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
  projection = projectComposerAssignments(intent, context),
  preview = projectFocusedTargetPreview(intent, context),
): readonly IWeaponPaletteRow[] {
  const { unit, session, grid } = context;
  if (!unit || !session) return [];

  const viewState = viewerKnownState(context, session);
  const geometry = intentWeaponGeometry(
    context.attackerId ?? unit.id,
    unit,
    session.units,
  );
  const focusedUnit = intent.focusedTargetId
    ? viewState.units[intent.focusedTargetId]
    : undefined;
  const inReach = (weapons: readonly IWeaponStatus[]) =>
    focusedUnit && grid
      ? deriveWeaponLegalityForTarget({
          weapons: weapons.map((weapon) =>
            loadedStatus(weapon, usableAmmo(unit)),
          ),
          ...geometry.forTarget(focusedUnit),
          composedTwist: intent.composedTwist,
          composedFrontTurret: intent.composedFrontTurret,
          grid,
          minimumRangeApplies: true,
        })
      : [];
  const lobbed = context.weapons
    .filter((weapon) => reachesFartherIndirectly(weapon, unit))
    .map((weapon) => ({ ...weapon, mode: 'Indirect' as const }));
  const together = volleyBlockedReason(intent, context);
  const legalityByWeaponId = new Map(
    [
      ...inReach(context.weapons),
      ...inReach(lobbed).filter((option) => option.available),
    ].map((option) => {
      const prone = together(option.weaponId);
      return [
        option.weaponId,
        prone ? { ...option, available: false, blockedReason: prone } : option,
      ];
    }),
  );
  const primaryTargetId = primaryTargetOf(intent, context) ?? null;
  const turrets = buildTurretControls(unit, session, intent);
  const assignmentByWeaponId = new Map(
    intent.assignments.map((assignment) => [assignment.weaponId, assignment]),
  );

  return context.weapons.map((weapon) =>
    buildWeaponPaletteRow(weapon, {
      turrets,
      intent,
      context,
      geometry,
      viewState,
      primaryTargetId,
      assignmentByWeaponId,
      legalityByWeaponId,
      projection,
      preview,
    }),
  );
}

/** Each location with the name a player reads. */
function aimOptions(
  locations: readonly AimedLocation[],
  target: IUnitGameState | undefined,
): IAimControl['options'] {
  return locations.map((location) => ({
    location,
    label: recordSheetWeaponLocationLabels(location, target?.isQuad).full,
  }));
}

/**
 * What the weapons assigned to the focused target may aim at; null when none
 * of them may aim. It aims them all at once; the others fire as usual.
 */
export function buildAimControl(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): IAimControl | null {
  const { unit, session } = context;
  const targetId = intent.focusedTargetId;
  if (!unit || !session || targetId === null) return null;
  const target = viewerKnownState(context, session).units[targetId];
  const offered = new Set<AimedLocation>();
  for (const { weaponId, targetId: at, mode } of intent.assignments) {
    const weapon = context.weapons.find((each) => each.id === weaponId);
    if (at !== targetId || !weapon) continue;
    const chosen = resolveWeaponFireMode(
      weaponId,
      mode ?? weapon.mode,
      weapon.name,
      unit,
    );
    for (const location of aimableLocations(unit, target, {
      ...weapon,
      mode: chosen,
    }))
      offered.add(location);
  }
  if (offered.size === 0) return null;
  const aim = intent.aimedLocations?.[targetId];
  return {
    targetId,
    chosen: aim && offered.has(aim) ? aim : null,
    options: aimOptions(
      AIMED_LOCATIONS.filter((location) => offered.has(location)),
      target,
    ),
  };
}

/** Ledger view-model: totals + projected heat + always-visible chips. */
export interface ILedgerModel {
  readonly totals: IVolleyLedgerTotals;
  /**
   * Projected end-of-turn heat after dissipation (never below 0). Undefined
   * for a unit without a heat scale, such as a vehicle.
   */
  readonly projectedHeat: number | undefined;
  /** What the coolant pod that the heat phase will spend cools, if it does. */
  readonly coolantPod?: number;
  /** Threshold chips of a unit with a heat scale — state changes, never absence. */
  readonly chips: readonly IThresholdChip[];
}

/**
 * Total the composed volley and derive the D10 threshold chips from the
 * heat SSOT. A unit with a heat scale always has its chips — a safe chip
 * renders as safe, not hidden — so threshold visibility never depends on
 * crossing state. A unit without one has neither chips nor projected heat.
 */
export function buildLedgerModel(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
  projection = projectComposerAssignments(intent, context),
): ILedgerModel {
  const hitProbabilityByWeaponId: Record<string, number> = {};
  projection.forecasts.forEach((forecast, weaponId) => {
    hitProbabilityByWeaponId[weaponId] = forecast.hitProbability;
  });
  // Engine damage and stealth armor heat the unit whether or not it fires.
  const standing = context.unit ? standingHeat(context.unit) : 0;
  const totals = deriveVolleyLedgerTotals({
    state: intent,
    // A shot does the damage of its range, not the listed one.
    weapons: context.weapons.map((weapon) => ({
      ...weapon,
      // The forecast has counted the shots of the mode.
      mode: undefined,
      damage: projection.forecasts.get(weapon.id)?.damage ?? weapon.damage,
    })),
    hitProbabilityByWeaponId,
    movementHeat: context.movementHeat + standing,
    heatDissipation: context.heatDissipation,
  });
  if (context.unit && !tracksHeat(context.unit)) {
    return { totals, projectedHeat: undefined, chips: [] };
  }
  const heatLeft =
    (context.unit?.heat ?? 0) +
    context.movementHeat +
    standing +
    totals.weaponHeat -
    combatComputerCooling(
      context.unit ?? {},
      context.movementHeat + standing + totals.weaponHeat,
    ) -
    context.heatDissipation;
  const coolantPod = context.unit
    ? coolantPodUse(
        context.unit,
        heatLeft,
        recordSheetWorkingHeatSinks(
          context.session?.units.find(({ id }) => id === context.attackerId)
            ?.heatSinks,
          context.unit,
        ),
      )?.cooling
    : undefined;
  const projectedHeat = Math.max(0, heatLeft - (coolantPod ?? 0));

  // The modifier the heat phase rolls both checks with.
  const heatCheckModifier = context.unit
    ? getHotDogHeatTargetNumberModifier(context.unit.abilities ?? []) +
      techOfficerHeatModifier(context.unit)
    : 0;
  const shutdownTN = getShutdownTN(projectedHeat, heatCheckModifier);
  const ammoTN = getAmmoExplosionTN(projectedHeat, heatCheckModifier);
  const chips: IThresholdChip[] = [
    {
      id: 'shutdown',
      label: 'Shutdown',
      targetNumber: shutdownTN,
      state:
        shutdownTN === Infinity ? 'auto' : shutdownTN > 0 ? 'risk' : 'safe',
      detail:
        shutdownTN === Infinity
          ? 'Automatic shutdown'
          : shutdownTN > 0
            ? `TN ${shutdownTN} to avoid`
            : `Safe below heat ${HEAT_THRESHOLDS.SHUTDOWN_CHECK} (at ${projectedHeat})`,
    },
    {
      id: 'ammo',
      label: 'Ammo',
      targetNumber: ammoTN,
      state: ammoTN === Infinity ? 'auto' : ammoTN > 0 ? 'risk' : 'safe',
      detail:
        ammoTN === Infinity
          ? 'Automatic explosion'
          : ammoTN > 0
            ? `TN ${ammoTN} to avoid explosion`
            : `Safe below heat ${HEAT_THRESHOLDS.AMMO_EXPLOSION_1} (at ${projectedHeat})`,
    },
  ];
  return {
    totals: { ...totals, netHeat: totals.netHeat - (coolantPod ?? 0) },
    projectedHeat,
    chips,
    ...(coolantPod !== undefined && { coolantPod }),
  };
}

/**
 * Volley Resolver summary lines: one per composed target group, primary
 * first (assignment order), with unit names for display.
 */
export function buildResolverGroupLines(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): readonly IResolverGroupLine[] {
  const primary = primaryTargetOf(intent, context);
  return selectVolleyGroups(intent).map((group) => ({
    targetId: group.targetId,
    targetName: unitName(context, group.targetId) ?? group.targetId,
    isPrimary: group.targetId === primary,
    weaponCount: group.weaponIds.length,
  }));
}

/** The focused working target, named for the band's target readout. */
/**
 * Fire enablement (spec: disabled-with-hint until >=1 LEGAL assignment):
 * at least one assignment must be legal against ITS OWN target under the
 * composed twist. Assignments are never auto-deselected — an
 * illegal-again assignment (e.g. after un-twisting) keeps rendering but
 * cannot carry the volley alone.
 */
export function anyLegalAssignment(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
  projection = projectComposerAssignments(intent, context),
): boolean {
  return context.grid !== null && projection.forecasts.size > 0;
}

/** One Twist Control option (Left / Straight / Right). */
export interface ITwistOption {
  readonly key: string;
  readonly label: string;
  /** Absolute secondary facing this option composes (null = no twist). */
  readonly facing: Facing | null;
  /** Where the choice points, when that is not `facing` or the hull's front. */
  readonly points?: Facing;
  readonly active: boolean;
}

/**
 * The three twist states (D7). Facing values come from the canonical
 * `getTwistedFacing` so the composed intent matches what `torsoTwist`
 * will declare at Fire exactly; left is the unit's own left. A main gun that
 * turns to any side (`range` 3) gets the turret's dial.
 */
export function buildTwistOptions(
  baseFacing: Facing,
  composedTwist: Facing | null,
  range: ReturnType<typeof torsoTwistRange> = 1,
): readonly ITwistOption[] {
  if (range === 3)
    return dialOptions(baseFacing, baseFacing, composedTwist ?? baseFacing);
  const left = getTwistedFacing(baseFacing, 'left');
  const right = getTwistedFacing(baseFacing, 'right');
  return [
    {
      key: 'left',
      label: 'Twist Left',
      facing: left,
      active: composedTwist === left,
    },
    {
      key: 'none',
      label: 'Straight',
      facing: null,
      active: composedTwist === null,
    },
    {
      key: 'right',
      label: 'Twist Right',
      facing: right,
      active: composedTwist === right,
    },
  ];
}

/** One turret the player may turn now, with the six facings it can take. */
export interface ITurretControl {
  readonly turret: VehicleTurret;
  readonly label: string;
  readonly testId: 'turret' | 'front-turret';
  readonly options: readonly ITwistOption[];
}

/** The facings as hexsides clockwise from the hull, laid out as a dial. */
const TURRET_DIAL = [
  ['left-front', 'Left Front', 5],
  ['forward', 'Forward', 0],
  ['right-front', 'Right Front', 1],
  ['left-rear', 'Left Rear', 4],
  ['rear', 'Rear', 3],
  ['right-rear', 'Right Rear', 2],
] as const;

/** The six facings round `front`; the one it has now drafts no turn. */
function dialOptions(
  front: Facing,
  current: Facing,
  chosen: Facing,
): readonly ITwistOption[] {
  return TURRET_DIAL.map(([key, label, hexsides]) => {
    const facing = ((front + hexsides) % 6) as Facing;
    return {
      key,
      label,
      facing: facing === current ? null : facing,
      points: facing,
      active: facing === chosen,
    };
  });
}

/**
 * The turret controls of a vehicle: none for a turret that cannot turn now.
 * Choosing the facing it already has drafts no turn.
 */
export function buildTurretControls(
  unit: IUnitGameState,
  session: IGameSession | null,
  intent: Pick<IAttackIntentState, 'composedTwist' | 'composedFrontTurret'>,
): readonly ITurretControl[] {
  const dual = hasTwoTurrets(unit);
  return (['main', 'front'] as const)
    .filter((turret) =>
      turretMayTurn(unit, turret, session?.events, session?.currentState.turn),
    )
    .map((turret) => {
      const current = turretFacingOf(unit, turret);
      const chosen =
        (turret === 'front'
          ? intent.composedFrontTurret
          : intent.composedTwist) ?? current;
      return {
        turret,
        label:
          turret === 'front' ? 'Front Turret' : dual ? 'Rear Turret' : 'Turret',
        testId: turret === 'front' ? 'front-turret' : 'turret',
        options: dialOptions(unit.facing, current, chosen),
      };
    });
}

/** Tells the player that turning the turret would bring a gun to bear. */
function turretHint(
  reason: string | undefined,
  weapon: IWeaponStatus,
  turrets: readonly ITurretControl[],
): string | undefined {
  if (!reason?.endsWith(' arc') || !isVehicleTurretMount(weapon)) return reason;
  const turret =
    weapon.vehicleMountLocation === VehicleLocation.TURRET_2 ? 'front' : 'main';
  const control = turrets.find((entry) => entry.turret === turret);
  return control
    ? `${reason}: turn the ${control.label.toLowerCase()}`
    : reason;
}
