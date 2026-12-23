import type {
  IEnvironmentalConditions,
  IGameState,
  IHexGrid,
  IToHitModifier,
  IToHitModifierDetail,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { ILOSInterveningTerrainEffect } from '@/utils/gameplay/lineOfSight';
import type { IRecordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';

import { DEFAULT_GUNNERY } from '@/constants/PilotConstants';
import { RangeBracket } from '@/types/gameplay';

import type { IIndirectFireProjection } from './combatProjection.indirectFire';
import type { ICombatLineOfSightContext } from './combatProjection.los';
import type { ISemiGuidedTagToHitContext } from './toHit/semiGuidedTagModifiers';

import { calculateGroundToAirAltitudeModifier } from './aerospace/groundToAir';
import { buildSecondaryTargetState } from './attackTargets';
import {
  buildC3TargetingOptions,
  buildEnvironmentalAttackModifiers,
} from './combatProjection.conditions';
import {
  boardINarcHomingModifiers,
  isTagDesignatorWeapon,
} from './designatorMarkers';
import { loadedSemiGuided } from './indirectFireSemiGuided';
import { impossibleRangeModifier } from './toHit/rangeModifiers';
export {
  deriveIndirectFireProjection,
  deriveIndirectFireUnavailableReason,
} from './combatProjection.indirectFire';
import { minimumRangeForWeapons } from './combatProjection.targeting';
import {
  getECMProtectedFlag,
  electronicWarfareFromUnits,
} from './electronicWarfare';
import { isGroundToGroundGameAttack } from './groundToGround';
import { terrainFeaturesAt } from './sessionTerrain';
import { unitAbilityIds } from './spaModifiers/canonicalize';
import { rangedTargetNumber } from './toHit/aggregation';
import { calculateVolleyToHit } from './toHit/c3';
import {
  calculateEnhancedImagingTerrainModifier,
  calculateInterveningTerrainModifier,
  filterTargetTerrainModifierForTarget,
} from './toHit/environmentModifiers';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  combineAttackModifiers,
} from './toHit/stateHydration';

interface IToHitProjectionInput {
  readonly firingFacts?: IRecordedFiringFacts;
  readonly attacker: IUnitToken;
  readonly targetUnitId?: string;
  readonly primaryTargetId?: string;
  readonly combatState?: IGameState | null;
  readonly rangeBracket: RangeBracket;
  readonly distance: number;
  readonly weapons: readonly IWeaponStatus[];
  readonly targetPartialCover: boolean;
  readonly targetTerrainFeatures?: readonly ITerrainFeature[];
  readonly targetAirborneTerrainFeatures?: readonly ITerrainFeature[];
  readonly targetTerrainModifier?: IToHitModifierDetail | null;
  readonly interveningTerrainEffects?: readonly ILOSInterveningTerrainEffect[];
  readonly indirectFire?: IIndirectFireProjection;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly losContext?: ICombatLineOfSightContext;
  readonly environmentalConditions?: IEnvironmentalConditions;
}

interface IToHitProjectionResult {
  readonly rangeBracket: RangeBracket;
  readonly toHitNumber: number;
  readonly toHitModifiers: readonly IToHitModifier[];
  readonly toHitReason: string;
  readonly c3BenefitApplied?: boolean;
  readonly c3SpotterId?: string | null;
  readonly c3SpotterRange?: number | null;
}

type UnitState = IGameState['units'][string];
type VolleyResult = ReturnType<typeof calculateVolleyToHit>;

interface IResolvedProjectionInput extends IToHitProjectionInput {
  readonly combatState: IGameState;
  readonly attackerUnit: UnitState;
  readonly targetUnit: UnitState;
  readonly targetUnitId: string;
  readonly contextModifiers: readonly IToHitModifierDetail[];
}

function formatToHitReason(
  toHitNumber: number,
  modifiers: readonly IToHitModifier[],
): string {
  return `To-hit ${toHitNumber}: ${modifiers
    .map(
      (modifier) =>
        `${modifier.name} ${modifier.value >= 0 ? '+' : ''}${modifier.value}`,
    )
    .join(', ')}`;
}

export function buildAttackContextModifiers({
  attackerUnit,
  targetUnit,
  targetTerrainModifier,
  targetTerrainFeatures = [],
  interveningTerrainEffects,
  environmentalConditions,
  weapon,
}: {
  readonly attackerUnit: IGameState['units'][string];
  readonly targetUnit: IGameState['units'][string];
  readonly targetTerrainModifier?: IToHitModifierDetail | null;
  readonly targetTerrainFeatures?: readonly ITerrainFeature[];
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly weapon?: Pick<IWeaponStatus, 'id' | 'name'>;
}): readonly IToHitModifierDetail[] {
  return [
    calculateInterveningTerrainModifier(interveningTerrainEffects),
    filterTargetTerrainModifierForTarget(targetTerrainModifier, targetUnit),
    calculateEnhancedImagingTerrainModifier({
      abilities: unitAbilityIds(attackerUnit),
      neuralInterfaceActive: attackerUnit.neuralInterfaceActive,
      targetTerrain: targetTerrainFeatures,
      target: targetUnit,
      interveningEffects: interveningTerrainEffects,
    }),
    calculateGroundToAirAltitudeModifier(attackerUnit, targetUnit),
    ...buildEnvironmentalAttackModifiers({
      environmentalConditions,
      weapon,
      attackerUnit,
      targetUnit,
    }),
  ].filter(
    (modifier): modifier is IToHitModifierDetail =>
      modifier !== null && modifier !== undefined,
  );
}

function buildProjectionAttackerState(
  input: Pick<
    IResolvedProjectionInput,
    | 'attackerUnit'
    | 'targetUnitId'
    | 'weapons'
    | 'contextModifiers'
    | 'grid'
    | 'firingFacts'
  > & {
    readonly secondaryTarget: ReturnType<typeof buildSecondaryTargetState>;
  },
) {
  const {
    attackerUnit,
    targetUnitId,
    weapons,
    secondaryTarget,
    contextModifiers,
  } = input;
  const primaryWeapon = weapons[0];
  const hydrated = buildWeaponAttackAttackerToHitState(
    attackerUnit,
    attackerUnit.gunnery ?? DEFAULT_GUNNERY,
    primaryWeapon
      ? {
          id: primaryWeapon.id,
          name: primaryWeapon.name,
          ...(primaryWeapon.category !== undefined
            ? { category: primaryWeapon.category }
            : {}),
          location: primaryWeapon.location,
        }
      : undefined,
    targetUnitId,
    secondaryTarget,
    {
      volley: weapons,
      firingFacts: input.firingFacts,
      terrainFeatures: terrainFeaturesAt(input.grid, attackerUnit.position),
      calledShot: weapons.some((weapon) => weapon.calledShot === true),
      teammateCalledShot: weapons.some(
        (weapon) => weapon.teammateCalledShot === true,
      ),
    },
  );
  return {
    ...hydrated,
    damageModifiers: combineAttackModifiers(
      hydrated.damageModifiers,
      contextModifiers,
    ),
  };
}

function targetEcmProtectedForProjection({
  attacker,
  attackerUnit,
  combatState,
  targetUnit,
  targetUnitId,
}: Pick<
  IResolvedProjectionInput,
  'attacker' | 'attackerUnit' | 'combatState' | 'targetUnit' | 'targetUnitId'
>): boolean {
  return getECMProtectedFlag(
    attackerUnit.position,
    attackerUnit.side as string,
    attacker.unitId,
    targetUnit.position,
    targetUnit.side as string,
    targetUnitId,
    electronicWarfareFromUnits(combatState.units),
  );
}

function buildProjectionSemiGuidedTagContext(
  input: Pick<
    IResolvedProjectionInput,
    | 'attacker'
    | 'attackerUnit'
    | 'combatState'
    | 'indirectFire'
    | 'targetUnit'
    | 'targetUnitId'
  > & { readonly primaryWeapon?: IWeaponStatus },
): ISemiGuidedTagToHitContext | undefined {
  const { primaryWeapon, targetUnit, indirectFire } = input;
  if (!primaryWeapon) return undefined;

  return {
    isSemiGuided: loadedSemiGuided(input.attackerUnit.ammoState, primaryWeapon),
    targetTagDesignated: targetUnit.tagDesignated,
    targetEcmProtected: targetEcmProtectedForProjection(input),
    isIndirectFire: indirectFire?.available === true,
    indirectFirePenalty: indirectFire?.toHitPenalty ?? 0,
  };
}

function calculateProjectionToHit(
  input: IResolvedProjectionInput,
): VolleyResult {
  const {
    attacker,
    combatState,
    rangeBracket,
    distance,
    weapons,
    attackerUnit,
    targetUnit,
    targetUnitId,
    indirectFire,
  } = input;
  const primaryWeapon = weapons[0];
  const attackerState = buildProjectionAttackerState({
    ...input,
    contextModifiers: [
      ...input.contextModifiers,
      ...boardINarcHomingModifiers(
        combatState.units,
        attacker.unitId,
        targetUnitId,
        primaryWeapon,
      ),
    ],
    // TAG fires in a phase of its own, so it is no secondary target.
    secondaryTarget: isTagDesignatorWeapon(primaryWeapon)
      ? undefined
      : buildSecondaryTargetState(
          combatState,
          attacker.unitId,
          targetUnitId,
          input.primaryTargetId,
        ),
  });
  const resolvedTargetTerrainFeatures =
    input.targetTerrainFeatures ??
    input.targetAirborneTerrainFeatures ??
    terrainFeaturesAt(input.grid, targetUnit.position);
  const targetState = buildWeaponAttackTargetToHitState(
    targetUnit,
    input.targetPartialCover,
    resolvedTargetTerrainFeatures,
  );
  const semiGuidedTagContext = buildProjectionSemiGuidedTagContext({
    ...input,
    primaryWeapon,
  });
  const minimumRange = minimumRangeForWeapons(
    weapons,
    distance,
    isGroundToGroundGameAttack(attackerUnit, targetUnit),
  );
  const c3State = indirectFire?.available ? undefined : combatState.c3State;
  return calculateVolleyToHit(
    {
      rules: combatState.rangedRules,
      attacker: attackerState,
      target: targetState,
      rangeBracket,
      range: distance,
      minRange: minimumRange,
      weaponId: primaryWeapon?.id,
      semiGuidedTagContext,
    },
    {
      attackerEntityId: attacker.unitId,
      targetPosition: targetUnit.position,
      directProfiles: c3State
        ? weapons
            .filter((weapon) => weapon.mode !== 'Indirect')
            .map((weapon) => weapon.ranges)
        : [],
      c3State,
      targetingOptions:
        c3State &&
        buildC3TargetingOptions({
          targetId: targetUnit.id,
          grid: input.grid,
          combatState,
          optionalRules: input.optionalRules,
          targetPosition: targetUnit.position,
          losContext: input.losContext,
        }),
    },
  );
}

function modifiersWithIndirectFire(
  toHitCalc: VolleyResult['toHitCalc'],
  indirectFire?: IIndirectFireProjection,
): {
  readonly toHitNumber: number;
  readonly modifiers: readonly IToHitModifier[];
} {
  const modifiers: IToHitModifier[] = toHitCalc.modifiers.map((modifier) => ({
    name: modifier.name,
    value: modifier.value,
    source: modifier.source,
    description: modifier.description,
  }));
  if (indirectFire?.available === true && indirectFire.toHitPenalty > 0) {
    modifiers.push({
      name: 'Indirect fire',
      value: indirectFire.toHitPenalty,
      source: 'other',
    });
  }

  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}

export function deriveToHitProjection(
  input: IToHitProjectionInput,
): IToHitProjectionResult | undefined {
  const {
    attacker,
    targetUnitId,
    combatState,
    rangeBracket,
    weapons,
    targetTerrainModifier,
    interveningTerrainEffects = [],
  } = input;

  if (!combatState || !targetUnitId || weapons.length === 0) return undefined;
  if (rangeBracket === RangeBracket.OutOfRange) {
    return undefined;
  }

  const attackerUnit = combatState.units[attacker.unitId];
  const targetUnit = combatState.units[targetUnitId];
  if (!attackerUnit || !targetUnit) return undefined;

  const { toHitCalc, c3Result } = calculateProjectionToHit({
    ...input,
    combatState,
    targetUnitId,
    attackerUnit,
    targetUnit,
    contextModifiers: buildAttackContextModifiers({
      attackerUnit,
      targetUnit,
      targetTerrainModifier,
      targetTerrainFeatures:
        input.targetTerrainFeatures ??
        terrainFeaturesAt(input.grid, targetUnit.position),
      interveningTerrainEffects,
      environmentalConditions: input.environmentalConditions,
      weapon: weapons[0],
    }),
  });
  if (impossibleRangeModifier(toHitCalc.modifiers)) return undefined;
  const { toHitNumber, modifiers } = modifiersWithIndirectFire(
    toHitCalc,
    input.indirectFire,
  );

  return {
    rangeBracket: c3Result?.bestBracket ?? rangeBracket,
    toHitNumber,
    toHitModifiers: modifiers,
    toHitReason: formatToHitReason(toHitNumber, modifiers),
    c3BenefitApplied: c3Result?.benefitApplied,
    c3SpotterId: c3Result?.spotterId,
    c3SpotterRange: c3Result?.spotterRange,
  };
}
