import type { IUnitUpkeepFacts } from '@/types/campaign/UnitCombatState';

import {
  mechCostSlots,
  type IMechCostUnit,
} from '@/lib/unit-cost/mechCostSlots';
import { unitRunningCosts } from '@/lib/unit-cost/runningCosts';
import { computeInfantryCarryingWeightFromContract } from '@/utils/construction/infantry/carryingWeight';

/** The fields of a unit file or saved design that the facts are read from. */
interface IUpkeepDesign {
  readonly unitType?: unknown;
  readonly type?: unknown;
  readonly tonnage?: unknown;
  readonly isOmni?: unknown;
  readonly squadSize?: unknown;
  readonly platoon?: { readonly squadCount?: unknown };
  readonly configuration?: unknown;
  readonly structure?: { readonly type?: unknown };
  readonly motionType?: unknown;
  readonly motiveType?: unknown;
}

/** A beast moves as its mount does; only these two swim (InfantryMount.java:262-305). */
function infantryMotion(unit: IUpkeepDesign): string | undefined {
  if (/^beast:(orca|hipposaur)/i.test(String(unit.motiveType)))
    return 'SUBMARINE';
  if (typeof unit.motionType !== 'string') return undefined;
  const motion = unit.motionType.toUpperCase();
  return motion === 'BEAST' ? 'FOOT' : motion;
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && value > 0 ? value : undefined;

/** A platoon's file states no tons; they are what its men and guns weigh. */
function platoonTons(design: object): number | undefined {
  const weight = computeInfantryCarryingWeightFromContract(
    design as Parameters<typeof computeInfantryCarryingWeightFromContract>[0],
  );
  return weight.available ? weight.weightDesign : undefined;
}

/** The upkeep facts of a unit file or saved design; undefined without tons. */
export function unitUpkeepFacts(design: object): IUnitUpkeepFacts | undefined {
  const unit = design as IUpkeepDesign;
  const kind = String(unit.unitType ?? unit.type ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const suits = kind === 'battlearmor' ? count(unit.squadSize) : undefined;
  // A squad whose file states no tons weighs a ton a suit
  // (BattleArmor.java:1392-1399).
  const tons =
    kind === 'infantry' ? platoonTons(design) : (unit.tonnage ?? suits);
  if (typeof tons !== 'number') return undefined;
  // A 'Mech file does not say "Omni"; a pod-mounted item does (mechCost.ts).
  const omni =
    unit.isOmni === true ||
    kind === 'omnimech' ||
    mechCostSlots(design as IMechCostUnit).some((slot) => slot.omniPod);
  // MegaMek Infantry.getSquadCount and BattleArmor.getSquadSize.
  const squads =
    kind === 'infantry' ? count(unit.platoon?.squadCount) : undefined;
  const motion = kind === 'infantry' ? infantryMotion(unit) : undefined;
  return {
    tons,
    ...(omni && { omni: true as const }),
    ...(unit.configuration === 'LAM' && { lam: true as const }),
    ...(/industrial/i.test(String(unit.structure?.type)) && {
      industrial: true as const,
    }),
    ...(motion && { infantryMotion: motion }),
    ...(kind === 'conventionalfighter' && {
      conventionalFighter: true as const,
    }),
    ...(squads && { squads }),
    ...(suits && { suits }),
    runningCosts: unitRunningCosts(design),
  };
}
