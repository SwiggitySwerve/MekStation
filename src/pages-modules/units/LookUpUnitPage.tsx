/**
 * The page of a unit that is for look-up only: a gun emplacement, a building or
 * a handheld weapon. It shows what the source file states, the Battle Value
 * worked out from it, and none of the cards of a unit that fights (MegaMek 48fcb2f64 BLKGunEmplacementFile.java:46-70,
 * BLKStructureFile.java:60-141, BLKHandheldWeaponFile.java:46-70).
 */
import type { IUnitDetails } from '@/types/pages';

import { CompendiumLayout } from '@/components/compendium';
import {
  Badge,
  CardSection,
  Notice,
  StatGrid,
  StatList,
  StatRow,
  TechBaseBadge,
} from '@/components/ui';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { parseRulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { getEraForYear } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV';
import {
  calculateLookUpUnitBV,
  plainMountName,
} from '@/utils/construction/lookUpUnitBV';

/**
 * MegaMek's names for source codes that no catalog item has
 * (AmmoType.java:4327 and 1417-1418, 48fcb2f64).
 */
const SOURCE_CODE_NAMES: Readonly<Record<string, string>> = {
  ISCruiseMissile90Ammo: 'Cruise Missile/90 Ammo',
  'ISArrowIVAir-Defense Arrow (ADA) MissilesAmmo':
    'Arrow IV Air-Defense Arrow (ADA) Missiles Ammo',
  // PowerGeneratorType.java:61-65
  'EXTERNAL PowerGenerator': 'External Power Generator',
  'FUSION PowerGenerator': 'Fusion Power Generator',
};

const sourceName = (plain: string): string => SOURCE_CODE_NAMES[plain] ?? plain;

type Mount = NonNullable<IUnitDetails['equipment']>[number] & {
  readonly name?: string;
};
type Group = 'Weapons' | 'Ammunition' | 'Power Generator' | 'Other Equipment';
const WEAPON_CATEGORIES: ReadonlySet<string> = new Set([
  'Energy',
  'Missile',
  'Ballistic',
  'Artillery',
]);
const GROUPS: readonly Group[] = [
  'Weapons',
  'Ammunition',
  'Power Generator',
  'Other Equipment',
];

interface IGunRow {
  readonly name: string;
  readonly group: Group;
  readonly count: number;
}

/** A generator and ammunition are told by the name; the catalog names no generator. */
function groupOf(source: string, category: string | undefined): Group {
  if (/ammo| pods$/i.test(source)) return 'Ammunition';
  if (/PowerGenerator$/.test(source)) return 'Power Generator';
  return !category || WEAPON_CATEGORIES.has(category)
    ? 'Weapons'
    : 'Other Equipment';
}

/**
 * One row per kind of mount, in the order of the file. A mount no catalog item
 * matches keeps the name its file gives, without the suffixes for turret
 * mounting, shots and size; the shots and size are said after the name.
 */
export function gunRows(mounts: readonly Mount[]): readonly IGunRow[] {
  const rows = new Map<string, IGunRow>();
  for (const { id, name: source = id } of mounts) {
    const entry = getEquipmentEntry(id);
    const size = /:SIZE:([\d.]+)$/i.exec(source)?.[1];
    const shots = /:Shots(\d+)#$/i.exec(source)?.[1];
    const plain = plainMountName(source);
    const name =
      (entry?.name ?? sourceName(plain)) +
      (size ? ` (${Number(size)} t)` : '') +
      (shots ? ` (${shots} shots)` : '');
    const group = groupOf(plain, entry?.category);
    rows.set(name, { name, group, count: (rows.get(name)?.count ?? 0) + 1 });
  }
  return Array.from(rows.values());
}

/** What each kind is, and the facts of its first card. */
function describe(unit: IUnitDetails): {
  readonly kind: string;
  readonly subtitle: string;
  readonly card: string;
  readonly facts: readonly (readonly [string, string | number | undefined])[];
} {
  // Unofficial is a source rating, not one of the app's rules levels.
  const level =
    unit.rulesLevel === 'UNOFFICIAL'
      ? 'Unofficial'
      : parseRulesLevel(unit.rulesLevel);
  const dated = [
    ['Year', unit.year],
    ['Era', unit.year ? getEraForYear(unit.year) : undefined],
    ['Rules Level', level],
  ] as const;
  if (unit.unitType === UnitType.BUILDING)
    return {
      kind: 'Building',
      subtitle: 'A building, for look-up only',
      card: 'Building',
      facts: [
        ['Building Type', unit.buildingType],
        ['Building Class', unit.buildingClass],
        ['Height', unit.height],
        ['Construction Factor', unit.constructionFactor],
        ['Armor Points', unit.armorPoints],
        ...dated,
      ],
    };
  if (unit.unitType === UnitType.HANDHELD_WEAPON)
    return {
      kind: 'Handheld Weapon',
      subtitle: 'A weapon a BattleMech carries, for look-up only',
      card: 'Handheld Weapon',
      facts: [
        ['Tonnage', `${unit.tonnage} t`],
        ['Armor Points', unit.armorPoints],
        ...dated,
        ['Source', unit.source],
        ['Role', unit.role],
      ],
    };
  return {
    kind: 'Gun Emplacement',
    subtitle: 'A gun on a building, for look-up only',
    card: 'Emplacement',
    facts: [
      [
        'Turret',
        unit.isTurret ? 'One, turns all round' : 'None, fires forward',
      ],
      ...dated,
    ],
  };
}

export default function LookUpUnitPage({
  unit,
  displayName,
  listHref,
}: {
  readonly unit: IUnitDetails;
  readonly displayName: string;
  readonly listHref: string;
}): React.ReactElement {
  const rows = gunRows(unit.equipment ?? []);
  const { kind, subtitle, card, facts } = describe(unit);
  const value = calculateLookUpUnitBV(unit);
  return (
    <CompendiumLayout
      title={displayName}
      subtitle={subtitle}
      breadcrumbs={[{ label: 'Units', href: listHref }, { label: displayName }]}
    >
      <div className="mb-6 flex flex-wrap gap-2">
        <TechBaseBadge
          techBase={
            unit.techBase === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE
          }
        />
        <Badge variant="muted" size="sm">
          {kind}
        </Badge>
      </div>
      <StatGrid cols={2} className="mb-6">
        <CardSection asCard title={card}>
          <StatList>
            {[
              ...facts,
              [
                'Battle Value',
                'bv' in value ? value.bv : 'Unavailable',
              ] as const,
            ].map(
              ([label, fact]) =>
                fact !== undefined &&
                fact !== '' && (
                  <StatRow
                    key={label}
                    label={label}
                    value={fact}
                    mono={typeof fact === 'number'}
                  />
                ),
            )}
          </StatList>
          {'missing' in value && (
            <Notice tone="info" className="mt-3">
              No Battle Value is worked out, because these have no known value:{' '}
              {value.missing.map(sourceName).join(', ')}.
            </Notice>
          )}
        </CardSection>
        {GROUPS.map((group) => {
          const listed = rows.filter((row) => row.group === group);
          return (
            listed.length > 0 && (
              <CardSection key={group} asCard title={group}>
                <StatList>
                  {listed.map(({ name, count }) => (
                    <StatRow key={name} label={name} value={`×${count}`} />
                  ))}
                </StatList>
              </CardSection>
            )
          );
        })}
      </StatGrid>
      <UnitQuirkSummary quirks={unit.quirks} weaponQuirks={unit.weaponQuirks} />
    </CompendiumLayout>
  );
}
