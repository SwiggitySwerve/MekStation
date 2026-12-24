import { z } from 'zod';

import { EngineType } from '@/types/construction/EngineType';
import {
  distinctBarMaterial,
  resolveBarMaterialRating,
  usesFixedWingBarArmor,
} from '@/types/construction/SupportArmorCodes';
import { WeightClass } from '@/types/enums/WeightClass';

import type { UnitType } from './BattleMechInterfaces';

import {
  AerospaceEngineType,
  AerospaceSubType,
  isAerospace,
  isConventionalFighter,
  isSmallCraft,
} from './AerospaceInterfaces';
import { BayType } from './CapitalShipInterfaces';

/** The editable aerospace family; capital ships have separate read-only stores. */
export function isEditableAerospace(unit: { unitType: UnitType }): boolean {
  return isAerospace(unit) || isConventionalFighter(unit) || isSmallCraft(unit);
}

/** Saved editor facts which the catalog contract cannot represent exactly. */
export const aerospaceEditorSchema = z
  .object({
    name: z.string(),
    // Optional on read: weightClass is derived from tonnage/subType on reopen,
    // while serializeCustomAerospaceState continues to emit the derived value for older builds.
    weightClass: z.enum(WeightClass).optional(),
    isFixedWingSupport: z.boolean().optional(),
    usesBarArmor: z.boolean().optional(),
    barRating: z.number().int().min(1).max(10).optional(),
    barMaterialRating: z.number().int().min(2).max(10).optional(),
    engineType: z.enum(EngineType),
    aerospaceEngineType: z.enum(AerospaceEngineType),
    engineRating: z.number().nonnegative(),
    fuelTons: z.number().nonnegative().optional(),
    structuralIntegrity: z.number().nonnegative(),
    heatSinkPool: z.number().nonnegative(),
    armorTonnage: z.number().nonnegative(),
    hasReinforcedCockpit: z.boolean(),
    hasEjectionSeat: z.boolean(),
    crew: z
      .object({
        crew: z.number().int().nonnegative(),
        passengers: z.number().int().nonnegative(),
        marines: z.number().int().nonnegative(),
        quartersTons: z.number().nonnegative(),
      })
      .nullable(),
    bays: z
      .array(
        z.object({
          type: z.enum(BayType),
          capacity: z.number().nonnegative(),
          // Three catalog-derived stores have NaN doors; JSON null retains "unknown".
          doors: z.number().int().nonnegative().nullable(),
          bayNumber: z.number().int().nonnegative(),
        }),
      )
      .optional(),
    mounts: z.array(
      z.object({
        name: z.string(),
        isRearMounted: z.boolean().optional(),
        linkedAmmoIndex: z.number().int().nonnegative().optional(),
        linkedAmmoId: z.string().optional(),
      }),
    ),
  })
  .refine((state) => state.isFixedWingSupport || state.fuelTons !== undefined, {
    path: ['fuelTons'],
    message: 'Fighter and small-craft designs require fuel tonnage.',
  });

/** Preserve native small-craft and support armor identity in the existing contract. */
export function serializeAerospaceArmorIdentity(
  type: string,
  context: {
    readonly isFixedWingSupport?: boolean;
    readonly usesBarArmor?: boolean;
    readonly barRating?: number;
    readonly barMaterialRating?: number;
    readonly armorTypeByArc?: Readonly<Record<string, number>>;
    readonly smallCraftArmorType?: string;
    readonly aerospaceSubType?: AerospaceSubType;
  },
): {
  type: string;
  barRating: number | undefined;
  barMaterialRating?: number;
  typeByArc?: Readonly<Record<string, number>>;
} {
  const isBarFws =
    !context.armorTypeByArc &&
    context.isFixedWingSupport === true &&
    usesFixedWingBarArmor(context, type === 'STANDARD');
  const resolvedMaterial = isBarFws
    ? resolveBarMaterialRating(context)
    : undefined;

  return {
    ...(context.armorTypeByArc ? { typeByArc: context.armorTypeByArc } : {}),
    type: context.armorTypeByArc
      ? 'PATCHWORK'
      : isBarFws
        ? 'BAR'
        : context.aerospaceSubType === AerospaceSubType.SMALL_CRAFT
          ? (context.smallCraftArmorType ?? type)
          : type,
    barRating: context.barRating,
    ...distinctBarMaterial(resolvedMaterial, context.barRating),
  };
}
