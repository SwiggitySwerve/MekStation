/**
 * What a unit's design costs new, from the bundled equipment price list. It
 * needs no load step, so the browser and the server read the same price.
 * `calculateUnitCost` says which kinds of unit have one.
 */
import type { IUnitNewPrice } from '@/types/campaign/UnitCombatState';

import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { unknownPlatoonGuns } from '@/lib/unit-cost/infantryCost';
import { withCostSlots } from '@/lib/unit-cost/mechCostSlots';
import { ratedEngineName } from '@/lib/unit-cost/ratedEngine';
import { SUIT_ARMOR, suitPartName } from '@/lib/unit-cost/smallUnitParts';
import { spareNames } from '@/lib/unit-cost/spareSystem';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import { logger } from '@/utils/logger';

import { partIdFor } from '../partIdentity';
import { isStandInPrice, listPrice, supplyKindOf } from '../repair/supplyPrice';
import { unitUpkeepFacts } from './unitUpkeepFacts';

/** Parts repairs ask for that the critical slots may not spell out. */
const SYSTEM_PARTS = [
  'standard-armor-pt',
  'Engine',
  'Gyro',
  'Cockpit',
  'Sensors',
  'Life Support',
  'Upper Arm Actuator',
  'Lower Arm Actuator',
  'Hand Actuator',
  'Upper Leg Actuator',
  'Lower Leg Actuator',
  'Foot Actuator',
  ...[
    'head',
    'center_torso',
    'left_torso',
    'right_torso',
    'left_arm',
    'right_arm',
    'left_leg',
    'right_leg',
    'center_leg',
  ].map((location) => `internal-structure-${location}`),
];

/** The price of one of each part that this design, and only a design, prices. */
function unitPartPrices(
  design: object,
  suitPart: string | undefined,
): Record<string, number> {
  const { criticalSlots } = design as {
    readonly criticalSlots?: Readonly<Record<string, readonly unknown[]>>;
  };
  const slots = Object.values(criticalSlots ?? {})
    .flat()
    .filter((slot): slot is string => typeof slot === 'string');
  return Object.fromEntries(
    Array.from(
      new Set([
        ...SYSTEM_PARTS,
        ...(suitPart ? [suitPart, SUIT_ARMOR] : []),
        ...slots,
      ]),
    )
      .filter((part) => isStandInPrice(part) && !isStandInPrice(part, design))
      .map((part) => [
        partIdFor(part),
        listPrice(supplyKindOf(part), part, design),
      ]),
  );
}

/**
 * The new price of a unit file or saved design, or undefined when its kind has
 * none, it cannot be priced, or a platoon has a field gun the catalog lacks.
 * Other parts without a known price add nothing, as they do when the unit is
 * sold.
 */
export function unitNewPrice(source: unknown): IUnitNewPrice | undefined {
  if (!source || typeof source !== 'object') return;
  const design = withCostSlots(source);
  const { techBase, techBaseMode } = design as {
    readonly techBase?: unknown;
    readonly techBaseMode?: unknown;
  };
  try {
    const unknownGuns = unknownPlatoonGuns(design);
    if (unknownGuns.length > 0) {
      logger.warn(
        `No new price: field guns not in the equipment catalog: ${unknownGuns.join(', ')}`,
      );
      return;
    }
    const total = calculateUnitCost(design, catalogPrice)?.total;
    if (!total || !Number.isFinite(total) || total < 0) return;
    const priceGroup = unitPriceGroup(design);
    const suitPart =
      priceGroup === 'battleArmor' ? suitPartName(design) : undefined;
    const partPrices = unitPartPrices(design, suitPart);
    const mech = priceGroup.startsWith('mech');
    const enginePart = mech ? ratedEngineName(design) : undefined;
    const upkeep = unitUpkeepFacts(design);
    return {
      cBills: total,
      ...(enginePart && { enginePart }),
      ...(mech && { spares: spareNames(design) }),
      ...(suitPart && { suitPart }),
      ...(upkeep && { upkeep }),
      ...(Object.keys(partPrices).length > 0 && { partPrices }),
      priceGroup,
      ...(typeof techBase === 'string' && { techBase }),
      ...(typeof techBaseMode === 'string' && { techBaseMode }),
    };
  } catch (error) {
    logger.warn('Could not price a campaign unit', { error });
    return;
  }
}
