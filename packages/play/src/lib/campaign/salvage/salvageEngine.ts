import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IContract } from '@/types/campaign/Mission';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvagePool,
  SalvageSplitMethod,
} from '@/types/campaign/Salvage';
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import {
  isSalvageEligibleAfterExit,
  readDeltaExitReason,
} from '@/lib/battle-session/outcome/deltaExitReason';
import { partIdFor } from '@/lib/campaign/partIdentity';
import { listPrice } from '@/lib/campaign/repair/supplyPrice';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import {
  partPriceMultiplier,
  partPriceTech,
  unitPriceMultiplier,
  unitPriceTech,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { partPriceGroup } from '@/lib/finances/partPriceGroup';
import { statedMultiplier } from '@/lib/finances/priceSettings';
import {
  unitPriceGroup,
  type IGroupedDesign,
} from '@/types/campaign/options/priceGroups';
import {
  CBILLS_PER_BATTLE_VALUE,
  DamageLevel,
  RECOVERY_PERCENTAGE_BY_DAMAGE,
  REPAIR_COST_PER_TON_BY_DAMAGE,
} from '@/types/campaign/Salvage';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  isSmallUnitRecord,
  trooperIndexOf,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import {
  applyHostileTerritoryModifier,
  emptyAward,
  resolveSalvagePercent,
  splitByContract,
  splitForCash,
} from './salvageEngine.allocation';
import { prepareSalvageUnitRecovery } from './salvageUnitRecovery';
export {
  applyHostileTerritoryModifier,
  resolveSalvagePercent,
  splitByContract,
  splitForCash,
} from './salvageEngine.allocation';
export interface IUnitValueMetadata extends IDesignTechnology {
  readonly unitType?: string;
  readonly motionType?: string;
  readonly designation: string;
  readonly tonnage: number;
  readonly battleValue?: number;
  /** Exact reference and source confirmed by the metadata lookup, if known. */
  readonly unitRef?: string;
  readonly unitSource?: IUnitCombatDelta['unitSource'];
}
export type UnitMetadataLookup = (unitId: string) => IUnitValueMetadata | null;
/** What designs cost new (`unitNewPrice`), keyed by design reference. */
export type SalvageNewPrices = Readonly<Record<string, IUnitNewPrice>>;
/** The campaign whose seed the salvage dice are rolled from. */
export type SalvageDiceCampaign = Parameters<typeof createKeyedRandom>[0];
const DEFAULT_LOOKUP: UnitMetadataLookup = () => null;
const DEFAULT_TONNAGE = 50;
const DEFAULT_BATTLE_VALUE = 1_000;
const DEFAULT_DESIGNATION = 'Unknown Mech';
const NON_SALVAGEABLE_KEYWORDS: readonly string[] = [
  'engine',
  'gyro',
  'internal structure',
  'internal-structure',
  'cockpit',
  'life support',
  'sensors',
];
function isSalvageablePart(componentName: string): boolean {
  const lower = componentName.toLowerCase();
  return !NON_SALVAGEABLE_KEYWORDS.some((kw) => lower.includes(kw));
}
export function classifyDamageLevel(
  delta: IUnitCombatDelta,
  initialStructurePerLocation: Readonly<Record<string, number>> | null = null,
): DamageLevel {
  if (delta.destroyed || delta.finalStatus === UnitFinalStatus.Destroyed) {
    return DamageLevel.Destroyed;
  }
  if (
    delta.destroyedLocations.includes('CT') ||
    delta.destroyedLocations.includes('Center Torso') ||
    delta.destroyedLocations.includes('CenterTorso')
  ) {
    return DamageLevel.Destroyed;
  }
  let structureLostPct = 0;
  if (initialStructurePerLocation) {
    const baselineTotal = Object.values(initialStructurePerLocation).reduce(
      (sum, v) => sum + v,
      0,
    );
    if (baselineTotal > 0) {
      const remainingTotal = Object.values(delta.internalsRemaining).reduce(
        (sum, v) => sum + v,
        0,
      );
      structureLostPct =
        Math.max(0, baselineTotal - remainingTotal) / baselineTotal;
    }
  } else {
    const zeroLocs = Object.values(delta.internalsRemaining).filter(
      (v) => v <= 0,
    ).length;
    structureLostPct = Math.min(1.0, zeroLocs * 0.14);
  }
  if (
    delta.finalStatus === UnitFinalStatus.Crippled ||
    structureLostPct >= 0.6
  ) {
    return structureLostPct >= 0.99 ? DamageLevel.Destroyed : DamageLevel.Heavy;
  }
  if (structureLostPct >= 0.3) return DamageLevel.Moderate;
  if (structureLostPct > 0 || delta.finalStatus === UnitFinalStatus.Damaged) {
    return DamageLevel.Light;
  }
  return DamageLevel.Intact;
}
export function computeRecoveryPercentage(level: DamageLevel): number {
  return RECOVERY_PERCENTAGE_BY_DAMAGE[level];
}
export function estimateUnitValue(meta: IUnitValueMetadata | null): number {
  const bv = meta?.battleValue ?? DEFAULT_BATTLE_VALUE;
  return Math.max(0, Math.round(bv * CBILLS_PER_BATTLE_VALUE));
}
export function estimateRepairCost(
  meta: IUnitValueMetadata | null,
  damageLevel: DamageLevel,
): number {
  const tonnage = meta?.tonnage ?? DEFAULT_TONNAGE;
  const perTon = REPAIR_COST_PER_TON_BY_DAMAGE[damageLevel];
  return Math.max(0, Math.round(tonnage * perTon));
}
export function estimatePartRepairCost(
  originalValue: number,
  recoveryPercentage: number,
): number {
  return Math.max(0, Math.round(originalValue * (1 - recoveryPercentage)));
}
/**
 * The campaign's part price setting for a salvaged part. A save from before the
 * price settings that nobody changed values salvage at the list price.
 */
function salvagePartMultiplier(
  options: Partial<ICampaignOptions>,
  name: string,
  design: IDesignTechnology,
): number {
  const partId = partIdFor(name);
  const group = partPriceGroup(partId);
  return statedMultiplier(options, group, partPriceTech(partId, design))
    ? partPriceMultiplier(options, partId, design)
    : 1;
}

/** The same for a unit whose design or new price is known. */
function salvageUnitMultiplier(
  options: Partial<ICampaignOptions>,
  design: (IDesignTechnology & IGroupedDesign) | null,
): number {
  if (!design) return 1;
  const group = unitPriceGroup(design);
  return statedMultiplier(options, group, unitPriceTech(design))
    ? unitPriceMultiplier(options, design)
    : 1;
}

function buildPartCandidates(
  delta: IUnitCombatDelta,
  matchId: string,
  damageLevel: DamageLevel,
  priceOptions: Partial<ICampaignOptions>,
  design: IDesignTechnology,
  unitTonnage: number | undefined,
): ISalvageCandidate[] {
  const candidates: ISalvageCandidate[] = [];
  for (const name of delta.destroyedComponents) {
    if (!isSalvageablePart(name)) continue;
    // The part's list price, times the campaign's price setting for it.
    const originalValue = Math.round(
      listPrice('component', name) *
        salvagePartMultiplier(priceOptions, name, design),
    );
    const partLevel =
      damageLevel === DamageLevel.Destroyed ? DamageLevel.Heavy : damageLevel;
    const recoveryPercentage = computeRecoveryPercentage(partLevel);
    const recoveredValue = Math.round(originalValue * recoveryPercentage);
    candidates.push({
      source: 'part',
      unitId: delta.unitId,
      ...(unitTonnage !== undefined && { unitTonnage }),
      designation: name,
      destroyedFromBattle: matchId,
      finalStatus: deltaToFinalStatus(delta),
      damageLevel: partLevel,
      originalValue,
      recoveredValue,
      recoveryPercentage,
      repairCostEstimate: estimatePartRepairCost(
        originalValue,
        recoveryPercentage,
      ),
      partId: `${delta.unitId}::${name}`,
      disposition: 'mercenary',
      status: 'pending',
    });
  }
  return candidates;
}
function deltaToFinalStatus(
  delta: IUnitCombatDelta,
): ISalvageCandidate['finalStatus'] {
  switch (delta.finalStatus) {
    case UnitFinalStatus.Damaged:
      return 'damaged';
    case UnitFinalStatus.Crippled:
      return 'crippled';
    case UnitFinalStatus.Destroyed:
      return 'destroyed';
    case UnitFinalStatus.Ejected:
      return 'ejected';
    case UnitFinalStatus.Intact:
    default:
      return 'intact';
  }
}
/**
 * Whether a wiped-out battle armor squad leaves nothing to salvage: its wreck
 * needs 10 or more on 2d6 (MekHQ e7adc2c6f ResolveScenarioTracker.java:478-482).
 * The dice are the campaign's own for this battle and unit. No dice are rolled
 * for any other unit, or without a campaign.
 */
function squadWreckIsLost(
  delta: IUnitCombatDelta,
  matchId: string,
  campaign: SalvageDiceCampaign | undefined,
): boolean {
  const isSquad = Object.keys(delta.internalsRemaining).some(
    (place) => trooperIndexOf(place) !== undefined,
  );
  if (!campaign || !delta.destroyed || !isSquad) return false;
  const random = createKeyedRandom(
    campaign,
    `salvage-battle-armor:${matchId}:${delta.unitId}`,
  );
  const die = () => Math.floor(random() * 6) + 1;
  return die() + die() < 10;
}
export function aggregateSalvageCandidates(
  outcome: ICombatOutcome,
  options?: {
    /** The campaign's options, for its price settings. */
    readonly priceOptions?: Partial<ICampaignOptions>;
    readonly campaign?: SalvageDiceCampaign;
    readonly lookup?: UnitMetadataLookup;
    readonly newPrices?: SalvageNewPrices;
    readonly hostileTerritory?: boolean;
    readonly initialStructure?: ReadonlyMap<
      string,
      Readonly<Record<string, number>>
    >;
  },
): ISalvagePool {
  const lookup = options?.lookup ?? DEFAULT_LOOKUP;
  const hostileTerritory = options?.hostileTerritory ?? false;
  const candidates: ISalvageCandidate[] = [];
  for (const delta of outcome.unitDeltas) {
    if (delta.side !== GameSide.Opponent) continue;
    const exitReason = readDeltaExitReason(outcome, delta);
    // A platoon or squad that lost troopers and still stands is people, not a
    // wreck, so only a wiped-out one is left behind.
    const stayedEligible = isSmallUnitRecord(delta.internalsRemaining)
      ? delta.destroyed
      : delta.finalStatus !== UnitFinalStatus.Intact &&
        delta.finalStatus !== UnitFinalStatus.Ejected;
    if (!isSalvageEligibleAfterExit(exitReason, stayedEligible)) continue;
    if (squadWreckIsLost(delta, outcome.matchId, options?.campaign)) continue;
    const baseline = options?.initialStructure?.get(delta.unitId) ?? null;
    const damageLevel = classifyDamageLevel(delta, baseline);
    const meta = lookup(delta.unitId);
    const designation = meta?.designation ?? DEFAULT_DESIGNATION;
    const recoveryPercentage = computeRecoveryPercentage(damageLevel);
    const priceOptions = options?.priceOptions ?? {};
    // From the new price of the design. MekHQ sums the used values of the
    // parts of the wreck (e7adc2c6f SalvageSettlement.java:161-162). An
    // unknown design keeps the estimate.
    const price = delta.unitRef
      ? options?.newPrices?.[delta.unitRef]
      : undefined;
    const originalValue = Math.round(
      (price?.cBills ?? estimateUnitValue(meta)) *
        salvageUnitMultiplier(priceOptions, price ?? meta),
    );
    const recoveredValue = Math.round(originalValue * recoveryPercentage);
    const repairCost = estimateRepairCost(meta, damageLevel);
    const recovery = prepareSalvageUnitRecovery(
      delta,
      outcome.matchId,
      outcome.capturedAt,
      meta?.unitSource === 'canonical' ? meta.unitRef : undefined,
    );
    candidates.push({
      source: 'unit',
      ...(recovery !== undefined ? { recovery } : {}),
      unitId: delta.unitId,
      designation,
      destroyedFromBattle: outcome.matchId,
      finalStatus:
        exitReason === 'ejected' ? 'ejected' : deltaToFinalStatus(delta),
      damageLevel,
      originalValue,
      recoveredValue,
      recoveryPercentage,
      repairCostEstimate: repairCost,
      disposition: 'mercenary',
      status: 'pending',
    });
    if (damageLevel === DamageLevel.Destroyed) {
      candidates.push(
        ...buildPartCandidates(
          delta,
          outcome.matchId,
          damageLevel,
          priceOptions,
          price ?? meta ?? {},
          meta?.tonnage,
        ),
      );
    }
  }
  const totalEstimatedValue = candidates.reduce(
    (sum, c) => sum + c.recoveredValue,
    0,
  );
  return {
    battleId: outcome.matchId,
    contractId: outcome.contractId,
    candidates,
    totalEstimatedValue,
    hostileTerritory,
  };
}
export function computeSalvage(
  outcome: ICombatOutcome,
  contract: IContract | null,
  options?: {
    readonly priceOptions?: Partial<ICampaignOptions>;
    readonly campaign?: SalvageDiceCampaign;
    readonly lookup?: UnitMetadataLookup;
    readonly newPrices?: SalvageNewPrices;
    readonly hostileTerritory?: boolean;
    /** The employer takes every wreck and pays the share, as on exchange. */
    readonly clanSalvageClause?: boolean;
    readonly initialStructure?: ReadonlyMap<
      string,
      Readonly<Record<string, number>>
    >;
  },
): ISalvageAllocation {
  const hostileTerritory =
    options?.hostileTerritory ?? contract?.hostileTerritory ?? false;
  const pool = aggregateSalvageCandidates(outcome, {
    priceOptions: options?.priceOptions,
    campaign: options?.campaign,
    lookup: options?.lookup,
    newPrices: options?.newPrices,
    hostileTerritory,
    initialStructure: options?.initialStructure,
  });
  if (!contract) {
    return {
      pool,
      employerAward: emptyAward('employer'),
      mercenaryAward: emptyAward('mercenary'),
      splitMethod: 'standalone',
      processed: false,
    };
  }
  const percent = resolveSalvagePercent(contract);
  if (contract.salvageRights === 'Exchange' || options?.clanSalvageClause)
    return splitForCash(pool, percent, outcome);
  return applyHostileTerritoryModifier(splitByContract(pool, percent), outcome);
}
export function summarizeAllocation(allocation: ISalvageAllocation): {
  readonly matchId: string;
  readonly contractId: string | null;
  readonly candidates: readonly ISalvageCandidate[];
  readonly totalValueEmployer: number;
  readonly totalValueMercenary: number;
  readonly hostileTerritoryPenalty: number;
  readonly exchangePaid?: number;
  readonly splitMethod: SalvageSplitMethod;
} {
  const isHostile = allocation.splitMethod === 'hostile_withdrawal';
  return {
    matchId: allocation.pool.battleId,
    contractId: allocation.pool.contractId,
    candidates: [
      ...allocation.mercenaryAward.candidates,
      ...allocation.employerAward.candidates,
    ],
    totalValueEmployer: allocation.employerAward.totalValue,
    totalValueMercenary: allocation.mercenaryAward.totalValue,
    hostileTerritoryPenalty: isHostile ? 0.5 : 1.0,
    exchangePaid: allocation.exchangePaid,
    splitMethod: allocation.splitMethod,
  };
}
