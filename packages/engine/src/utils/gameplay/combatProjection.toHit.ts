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
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { itemAt } from '@/utils/indexed';

import type { IIndirectFireProjection } from './combatProjection.indirectFire';
import type { ICombatLineOfSightContext } from './combatProjection.los';

import { flightAttackModifier } from './aerospace/flightAttack';
import { buildSecondaryTargetState } from './attackTargets';
import {
  buildC3TargetingOptions,
  buildEnvironmentalAttackModifiers,
} from './combatProjection.conditions';
import {
  boardNarcPodModifiers,
  isTagDesignatorWeapon,
} from './designatorMarkers';
import {
  ghostTargetEffect,
  ghostTargetModifiers,
} from './electronicWarfare/ghostTargets';
import { directMortarModifiers } from './indirectFire';
import { loadedSemiGuided } from './indirectFireSemiGuided';
import { impossibleRangeModifier } from './toHit/rangeModifiers';
export { deriveIndirectFireProjection } from './combatProjection.indirectFire';
import { minimumRangeForWeapons } from './combatProjection.targeting';
import { isGroundToGroundGameAttack } from './groundToGround';
import { terrainFeaturesAt } from './sessionTerrain';
import { unitAbilityIds } from './spaModifiers/canonicalize';
import { rangedTargetNumber } from './toHit/aggregation';
import { calculateVolleyToHit } from './toHit/c3';
import {
  calculateEnhancedImagingTerrainModifier,
  calculateInterveningTerrainModifier,
} from './toHit/environmentModifiers';
import { probeWoodsRelief } from './toHit/probeRelief';
import {
  applySemiGuidedTag,
  semiGuidedTagPreviewNote,
  type ISemiGuidedTagToHitContext,
} from './toHit/semiGuidedTagModifiers';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  combineAttackModifiers,
} from './toHit/stateHydration';

interface IToHitProjectionInput {
  readonly firingFacts?: IRecordedFiringFacts;
  readonly attacker: IUnitToken;
  readonly targetUnitId?: string;
  readonly firedTargetIds?: readonly string[];
  readonly combatState?: IGameState | null;
  readonly rangeBracket: RangeBracket;
  readonly distance: number;
  readonly weapons: readonly IWeaponStatus[];
  readonly targetPartialCover: boolean;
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
  state,
  attackerUnit,
  targetUnit,
  targetTerrainModifier,
  targetTerrainFeatures = [],
  interveningTerrainEffects,
  environmentalConditions,
  weapon,
}: {
  readonly state: IGameState;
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
    targetTerrainModifier,
    calculateEnhancedImagingTerrainModifier({
      abilities: unitAbilityIds(attackerUnit),
      neuralInterfaceActive: attackerUnit.neuralInterfaceActive,
      targetTerrain: targetTerrainFeatures,
      target: targetUnit,
      interveningEffects: interveningTerrainEffects,
    }),
    probeWoodsRelief({
      state,
      attackerId: attackerUnit.id,
      targetId: targetUnit.id,
      interveningEffects: interveningTerrainEffects,
      targetTerrain: targetTerrainFeatures,
    }),
    ...ghostTargetModifiers(
      ghostTargetEffect(state, attackerUnit, targetUnit),
      {
        isTag: weapon !== undefined && isTagDesignatorWeapon(weapon),
        followsTag:
          targetUnit.tagDesignated === true &&
          weapon !== undefined &&
          loadedSemiGuided(usableAmmo(attackerUnit), weapon),
      },
    ),
    flightAttackModifier(attackerUnit, targetUnit, weapon?.name),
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
          ...(primaryWeapon.mode !== undefined && { mode: primaryWeapon.mode }),
          aimedLocation: primaryWeapon.aimedLocation,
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

function buildProjectionSemiGuidedTagContext(
  input: Pick<
    IResolvedProjectionInput,
    'attackerUnit' | 'indirectFire' | 'targetUnit'
  > & { readonly primaryWeapon?: IWeaponStatus },
): ISemiGuidedTagToHitContext | undefined {
  const { primaryWeapon, targetUnit, indirectFire } = input;
  if (!primaryWeapon) return undefined;

  return {
    isSemiGuided: loadedSemiGuided(
      usableAmmo(input.attackerUnit),
      primaryWeapon,
    ),
    targetTagDesignated: targetUnit.tagDesignated,
    isIndirectFire: indirectFire?.available === true,
    indirectFirePenalty: indirectFire?.toHitPenalty ?? 0,
    spotterAttacked: indirectFire?.spotterAttackedThisTurn,
    isBlindLob: indirectFire?.basis === 'blind',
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
  const primaryWeapon = itemAt(weapons, 0);
  const attackerState = buildProjectionAttackerState({
    ...input,
    contextModifiers: [
      ...input.contextModifiers,
      ...directMortarModifiers(primaryWeapon, indirectFire?.available === true),
      ...boardNarcPodModifiers(
        combatState.units,
        attacker.unitId,
        targetUnitId,
        primaryWeapon,
        {
          isIndirect: indirectFire?.available === true,
          optionalRules: input.optionalRules,
        },
      ),
    ],
    // TAG fires in a phase of its own, so it is no secondary target.
    secondaryTarget: isTagDesignatorWeapon(primaryWeapon)
      ? undefined
      : buildSecondaryTargetState(
          combatState,
          attacker.unitId,
          targetUnitId,
          input.firedTargetIds,
        ),
  });
  const resolvedTargetTerrainFeatures =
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
): readonly IToHitModifier[] {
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

  return modifiers;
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
      state: combatState,
      attackerUnit,
      targetUnit,
      targetTerrainModifier,
      targetTerrainFeatures: terrainFeaturesAt(input.grid, targetUnit.position),
      interveningTerrainEffects,
      environmentalConditions: input.environmentalConditions,
      weapon: weapons[0],
    }),
  });
  if (impossibleRangeModifier(toHitCalc.modifiers)) return undefined;
  const tagContext = buildProjectionSemiGuidedTagContext({
    attackerUnit,
    targetUnit,
    indirectFire: input.indirectFire,
    primaryWeapon: weapons[0],
  });
  const marked: readonly IToHitModifier[] = applySemiGuidedTag(
    tagContext,
    modifiersWithIndirectFire(toHitCalc, input.indirectFire),
  );
  const note = semiGuidedTagPreviewNote(tagContext, marked);
  const modifiers = note ? [...marked, note] : marked;
  const toHitNumber = rangedTargetNumber(modifiers);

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
