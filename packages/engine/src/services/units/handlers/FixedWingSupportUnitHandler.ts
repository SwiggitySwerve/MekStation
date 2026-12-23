import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IConventionalFighter } from '@/types/unit/AerospaceInterfaces';

import {
  resolveFwsBlkFuelPoints,
  validateFixedWingSupport,
  validateFixedWingSupportFuel,
} from '@/utils/construction/aerospace/fixedWingSupport';
import { resolveFwsArmorTypeCode } from '@/utils/construction/aerospace/fixedWingSupportValidation';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { FIXED_WING_SUPPORT_MEDIUM_MAX_TONS } from '@/utils/construction/vehicle/engine';

import { ConventionalFighterUnitHandler } from './ConventionalFighterUnitHandler';
import { withNativeConstruction } from './nativeSourceConstruction';
import {
  createValidationMessages,
  type UnitFieldParseMessages,
  type UnitValidationMessages,
} from './unitHandlerShared';

/** A missing or malformed native quantity is unavailable. Sparse editor
 * projections may omit it altogether. */
function nativeFuel(document: IBlkDocument): number | undefined {
  const fuel = resolveFwsBlkFuelPoints(document);
  if (fuel.status === 'present') return fuel.fuelPoints;
  return fuel.status === 'absent-partial' ? undefined : Number.NaN;
}

/** FWS keeps the established aerospace-store identity (#2487, FU57/61).
 * Native admission/validity belongs to FWS, not conventional-fighter limits.
 */
export class FixedWingSupportUnitHandler extends ConventionalFighterUnitHandler {
  override readonly displayName = 'Fixed-Wing Support';
  // FixedWingSupport.java:57,131-133 overrides isSupportVehicle() -> true, so
  // TestEntity.java:147-148 verifies it with TestSupportVehicle(tankOption -> 0 t).
  protected override readonly isSupportVehicleHandler = true;
  override readonly canHandle = (document: IBlkDocument): boolean =>
    document.unitType.toLowerCase() === 'fixedwingsupport';

  protected override sourceSizeErrors(): string[] {
    return [];
  }

  protected override parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IConventionalFighter> & UnitFieldParseMessages {
    const base = super.parseTypeSpecificFields(document);
    const resolvedArmorType = resolveFwsArmorTypeCode(document);
    const resolvedFuel = nativeFuel(document);
    const fields = {
      ...base,
      ...(resolvedFuel !== undefined ? { fuel: resolvedFuel } : {}),
      ...(resolvedArmorType !== undefined
        ? { armorType: resolvedArmorType }
        : {}),
      isFixedWingSupport: true,
      // Preserve published BV for already-loadable small/medium FWS sources.
      isSupportVehicle:
        document.tonnage > FIXED_WING_SUPPORT_MEDIUM_MAX_TONS
          ? true
          : undefined,
    };
    return fields;
  }

  protected override constructionUnit(
    unit: IConventionalFighter,
  ): IConventionalFighter {
    const source = unit.nativeAerospaceConstruction;
    if (!source) return unit;
    const points = nativeFuel(source);
    if (points === undefined || Object.is(points, unit.fuel)) return unit;

    // Only the retained measurement belongs to the previous fuel count.
    // A separately supplied total is still checked by the common rules.
    const previous = withNativeConstruction(unit, source, this.category);
    const tags = { ...source.rawTags };
    const key =
      Object.keys(tags).find((name) => name.toLowerCase() === 'fuel') ?? 'fuel';
    tags[key] = String(unit.fuel);
    const edited = { ...source, fuel: unit.fuel, rawTags: tags };
    return Object.is(unit.totalWeight, previous.totalWeight)
      ? withNativeConstruction(unit, edited, this.category)
      : { ...unit, nativeAerospaceConstruction: edited };
  }

  protected override validateTypeSpecificRules(
    unit: IConventionalFighter,
  ): UnitValidationMessages {
    const result = createValidationMessages();
    const source = unit.nativeAerospaceConstruction;
    result.errors.push(
      ...(source
        ? validateFixedWingSupport(source)
        : validateFixedWingSupportFuel({
            fuelPoints: unit.fuel,
            engineCode: unit.engineType,
            equipment: unit.equipment,
            isAirship:
              String(unit.motionType).trim().toLowerCase() === 'airship',
          })),
    );
    return result;
  }

  protected override calculateTypeSpecificBV(
    unit: IConventionalFighter,
  ): number {
    const result = calculateBattleValueForUnit(unit);
    if (result.kind !== 'aerospace')
      throw new Error('FWS requires aerospace BV dispatch');
    return result.breakdown.final;
  }
}
