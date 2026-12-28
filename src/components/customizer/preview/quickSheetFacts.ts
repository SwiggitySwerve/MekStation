/**
 * Label the same values read by the paper bindings. No editor stores or totals.
 */
import type { ICapitalRecordSheetData } from '@/services/printing/recordsheet/dataExtractors.capital';
import type { IRecordSheetData, IRecordSheetEquipment } from '@/types/printing';

import { capitalBayLabel } from '@/services/printing/recordsheet/dataExtractors.capital';
import { battleArmorMovementLine } from '@/services/printing/svgRecordSheetRenderer/battlearmor/bindings';
import { formatSheetBattleValue } from '@/services/printing/svgRecordSheetRenderer/battleValueText';
import { formatInfantrySheetTransportWeight } from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { infantryMovementLines } from '@/services/printing/svgRecordSheetRenderer/infantry/movement';
import { computeProtoMechPipCounts } from '@/services/printing/svgRecordSheetRenderer/protomech/bindings';
import { protoMechMovementText } from '@/services/printing/svgRecordSheetRenderer/protomech/movement';
import {
  formatRecordSheetSubtitleMass,
  recordSheetMassContext,
} from '@/services/printing/svgRecordSheetRenderer/recordSheetMassText';
import { vehicleLocationStructure } from '@/services/printing/svgRecordSheetRenderer/vehicle/bindings';
import { vehicleJumpMP } from '@/services/printing/svgRecordSheetRenderer/vehicle/movement';
import {
  capitalArcLabel,
  capitalArcRank,
  tallyCapitalRows,
} from '@/services/units/unitLoaderService/capitalShipView';
import { mapSheetRangeText } from '@/utils/gameplay/artillery/artilleryWeapons';
import { formatNativeUnitMass } from '@/utils/physical/unitMassFormatting';
import { composeUnitName } from '@/utils/unit/composeUnitName';

export type QuickSheetData = IRecordSheetData | ICapitalRecordSheetData;
export type SheetFact = readonly [
  label: string,
  value: string | number | undefined,
];

export function quickSheetIdentity(data: QuickSheetData): {
  name: string;
  bvLabel: string;
  bv: string;
} {
  const { header } = data;
  const defensive =
    data.unitType === 'capital' && data.bv.scope === 'defensive-only'
      ? data.bv.defensive
      : undefined;
  return {
    name:
      data.unitType === 'capital'
        ? header.unitName
        : composeUnitName(header.chassis, header.model),
    bvLabel: defensive === undefined ? 'BV' : 'Defensive BV',
    bv: formatSheetBattleValue(defensive ?? header.battleValue),
  };
}

function family(data: QuickSheetData): string {
  switch (data.unitType) {
    case 'vehicle':
      return data.isSupportVehicle ? 'Support Vehicle' : 'Vehicle';
    case 'aerospace':
      if (data.smallCraftMotionType) return 'Small Craft';
      if (data.isFixedWingSupport) return 'Fixed-Wing Support';
      return data.isConventional ? 'Conventional Fighter' : 'Aerospace Fighter';
    case 'mech':
      return 'BattleMech';
    case 'protomech':
      return 'ProtoMech';
    case 'battlearmor':
      return 'Battle Armor';
    case 'infantry':
      return 'Infantry';
    case 'capital':
      return data.shipType;
  }
}

export function quickSheetSubtitle(data: QuickSheetData): string {
  const { header } = data;
  const mass =
    data.unitType === 'infantry'
      ? formatInfantrySheetTransportWeight(header.tonnage)
      : data.unitType === 'vehicle' || data.unitType === 'aerospace'
        ? formatRecordSheetSubtitleMass(recordSheetMassContext(data), ' ')
        : formatNativeUnitMass(header.tonnage, {
            kilogramStandard: false,
            tonPrecision: 0,
          });
  const transport =
    data.unitType === 'infantry' || data.unitType === 'battlearmor';
  return (
    [family(data), transport ? `${mass} transport` : mass, header.techBase]
      .filter(Boolean)
      // Keep a separator with the preceding fact when the subtitle wraps.
      .join('\u00a0· ')
  );
}

export function quickSheetVitals(data: QuickSheetData): SheetFact[] {
  switch (data.unitType) {
    case 'vehicle': {
      const facts: SheetFact[] = [
        ['Motion', data.motionType],
        ['Cruise', data.cruiseMP],
        ['Flank', data.flankMP],
      ];
      const jump = vehicleJumpMP(data);
      if (jump !== undefined) facts.push(['Jump', jump]);
      return facts;
    }
    case 'mech':
      return [
        ['Walk', data.movement.walkMP],
        ['Run', data.movement.runMP],
        [
          'Jump',
          data.movement.jumpJets === undefined
            ? data.movement.jumpMP
            : `${data.movement.jumpMP} (${data.movement.jumpJets} ${data.movement.jumpJets === 1 ? 'Jet' : 'Jets'})`,
        ],
        ['Armor', data.armor.totalPoints],
        ['Structure', data.structure.totalPoints],
        ['Cooling', data.heatSinks.capacity],
      ];
    case 'protomech': {
      const move = protoMechMovementText(data);
      const facts: SheetFact[] = [
        [data.isGlider ? 'Glide' : 'Walk', data.walkMP],
        ['Run', move.run],
        [move.secondaryLabel.replace(/:$/, ''), move.secondaryMP],
      ];
      if (move.ground) facts.push(['Ground', move.ground]);
      return facts;
    }
    case 'aerospace':
    case 'capital':
      return [
        ['Safe Thrust', data.safeThrust],
        ['Max Thrust', data.maxThrust],
        ['SI', data.structuralIntegrity],
        ['Fuel', data.unitType === 'capital' ? data.fuel : data.fuelPoints],
        [
          'Cooling',
          data.unitType === 'capital'
            ? data.heatCapacity
            : data.heatSinks.capacity,
        ],
      ];
    case 'infantry': {
      const facts: SheetFact[] = [['Troopers', data.platoonSize]];
      for (const line of infantryMovementLines(data))
        if (line) facts.push([line.mode, line.mp]);
      return facts;
    }
    case 'battlearmor': {
      const facts: SheetFact[] = [
        ['Troopers', data.squadSize],
        ['Ground', data.walkMP],
      ];
      const second = battleArmorMovementLine(data);
      if (second) facts.push([second.label.replace(/ MP:$/, ''), second.mp]);
      return facts;
    }
  }
}

export interface IProtectionLine {
  readonly label: string;
  readonly armor: number;
  readonly rear?: number;
  readonly structure?: number;
}

/** Keep fore and aft together, then show each left/right pair in source order. */
function pairOppositeFaces(entries: IProtectionLine[]): IProtectionLine[] {
  const aft = entries.findIndex(
    ({ label }) => label === 'Rear' || label === 'Aft',
  );
  if (aft > 1) entries.splice(1, 0, ...entries.splice(aft, 1));
  return entries;
}

function shotCount(count: number): string {
  return `${count} ${count === 1 ? 'shot' : 'shots'}`;
}

/** Read only the combat facts that reached the paper inventory, including zero shots. */
export function quickSheetItemDetail(item: IRecordSheetEquipment): string {
  if (item.isAmmo) {
    return item.ammoCount === undefined ? '' : shotCount(item.ammoCount);
  }
  if (!item.isWeapon) return '';
  const values: string[] = [];
  const supplied = (value: number | string) =>
    value !== '' && value !== '-' && value !== '—';
  if (supplied(item.damage)) values.push(`Damage ${item.damage}`);
  const ranges = [item.short, item.medium, item.long];
  // A piece's and a cruise missile's catalog ranges count map sheets.
  const sheets = mapSheetRangeText(item.name, item.name);
  if (sheets) values.push(`Range ${sheets}`);
  else if (ranges.some(supplied)) values.push(`Range ${ranges.join('/')}`);
  if (supplied(item.minimum) && Number(item.minimum) > 0)
    values.push(`Min ${item.minimum}`);
  if (supplied(item.heat)) values.push(`Heat ${item.heat}`);
  return values.join(' · ');
}

const protoNames: Record<
  keyof ReturnType<typeof computeProtoMechPipCounts>,
  string
> = {
  HD: 'Head',
  T: 'Torso',
  L: 'Legs',
  LA: 'Left Arm',
  RA: 'Right Arm',
  MG: 'Main Gun',
};

/** Group identical items within their original bay. Keep other bays separate. */
export function quickSheetBays(data: ICapitalRecordSheetData): SheetFact[] {
  return data.weaponBays.map((bay) => {
    const items = tallyCapitalRows(
      bay.items.map((item) => ({
        label:
          item.ammoCount === undefined
            ? (item.displayName ?? item.name)
            : `${item.displayName} (${shotCount(item.ammoCount)})`,
        count: 1,
      })),
    );
    return [
      capitalBayLabel(data.shipType, bay),
      items
        .map((item) =>
          item.count > 1 ? item.count + ' × ' + item.label : item.label,
        )
        .join(', '),
    ];
  });
}

export function quickSheetProtection(data: QuickSheetData): IProtectionLine[] {
  switch (data.unitType) {
    case 'vehicle':
      return pairOppositeFaces(
        data.armorLocations.map(({ location, current }) => ({
          label: location,
          armor: current,
          structure: vehicleLocationStructure(data.header.tonnage, location),
        })),
      );
    case 'aerospace':
      return pairOppositeFaces(
        data.armorArcs.map(({ arc, current }) => ({
          label: arc,
          armor: current,
        })),
      );
    case 'capital':
      return pairOppositeFaces(
        [...data.armor]
          .sort((a, b) => capitalArcRank(a.arc) - capitalArcRank(b.arc))
          .map(({ arc, points }) => ({
            label: capitalArcLabel(arc),
            armor: points,
          })),
      );
    case 'mech':
      return data.armor.locations.map((entry) => ({
        label: entry.location,
        armor: entry.current,
        rear: entry.rear,
        structure: data.structure.locations.find(
          (location) => location.abbreviation === entry.abbreviation,
        )?.points,
      }));
    case 'protomech': {
      const counts = computeProtoMechPipCounts(data);
      return (Object.keys(counts) as (keyof typeof counts)[]).flatMap(
        (code) => {
          const entry = counts[code];
          return entry ? [{ label: protoNames[code], ...entry }] : [];
        },
      );
    }
    case 'battlearmor':
      return data.troopers.map((suit) => ({
        label: `Trooper ${suit.index}`,
        armor: suit.armorPips,
      }));
    case 'infantry':
      return [];
  }
}
