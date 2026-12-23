import { ServiceError } from '@/services/common/errors';

import type { RecordSheetPrintableData } from './dispatchTarget';

/**
 * Thrown when a record sheet would print an armor value that is not a finite
 * number (NaN, undefined or Infinity). Like `AssetLoadError` from the template
 * loader, it stops the render, so preview, print and PDF export report it the
 * way they report a template that failed to load.
 */
export class RecordSheetArmorValueError extends ServiceError {
  constructor(
    public readonly unitType: string,
    public readonly location: string,
    public readonly value: unknown,
  ) {
    super(
      `Record sheet armor for ${unitType} location "${location}" is ${String(value)}, not a number of armor points.`,
      'RECORD_SHEET_ARMOR_VALUE',
      { unitType, location, value: String(value) },
    );
    this.name = 'RecordSheetArmorValueError';
  }
}

/** A stated maximum is printed (skeleton "current/maximum"); an absent one is not. */
function withMaximum(
  location: string,
  current: unknown,
  maximum: unknown,
): readonly (readonly [string, unknown])[] {
  return maximum === undefined
    ? [[location, current]]
    : [
        [location, current],
        [`${location} (Maximum)`, maximum],
      ];
}

/** Every armor figure the sheet prints, labelled by its location. */
function printedArmor(
  data: RecordSheetPrintableData,
): readonly (readonly [string, unknown])[] {
  switch (data.unitType) {
    case 'mech':
      return data.armor.locations.flatMap((loc) =>
        loc.rear === undefined
          ? [[loc.location, loc.current] as const]
          : [
              [loc.location, loc.current] as const,
              [`${loc.location} (Rear)`, loc.rear] as const,
            ],
      );
    case 'vehicle':
      return data.armorLocations.flatMap((loc) =>
        withMaximum(loc.location, loc.current, loc.maximum),
      );
    case 'aerospace':
      return data.armorArcs.flatMap((arc) =>
        withMaximum(arc.arc, arc.current, arc.maximum),
      );
    case 'battlearmor':
      return data.troopers.flatMap((trooper) => [
        [`Trooper ${trooper.index}`, trooper.armorPips] as const,
        [
          `Trooper ${trooper.index} (Maximum)`,
          trooper.maximumArmorPips,
        ] as const,
      ]);
    case 'protomech':
      return data.protos.flatMap((proto) =>
        Object.entries(proto.armorByLocation).flatMap(([location, armor]) => [
          [`ProtoMech ${proto.index} ${location}`, armor.current] as const,
          [
            `ProtoMech ${proto.index} ${location} (Maximum)`,
            armor.maximum,
          ] as const,
        ]),
      );
    case 'capital':
      return data.armor.map((arc) => [arc.arc, arc.points]);
    case 'infantry':
      // Infantry print an armor kit, not armor points.
      return [];
  }
}

/**
 * Refuse sheet data whose printed armor is not a finite number, before any
 * template is loaded or bound.
 *
 * @throws RecordSheetArmorValueError naming the first bad location
 */
export function assertPrintableArmor(data: RecordSheetPrintableData): void {
  for (const [location, value] of printedArmor(data))
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new RecordSheetArmorValueError(data.unitType, location, value);
}
