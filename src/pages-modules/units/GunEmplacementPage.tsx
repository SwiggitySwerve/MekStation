/**
 * The page of a gun emplacement: a gun on a building, to look up only. It has
 * no weight, armor, movement or cost of its own (MegaMek 48fcb2f64
 * GunEmplacement.java:266-270, BLKGunEmplacementFile.java:46-70), so it shows
 * none of the cards of a unit that fights.
 */
import type { IUnitDetails } from '@/types/pages';

import { CompendiumLayout } from '@/components/compendium';
import {
  Badge,
  CardSection,
  StatGrid,
  StatList,
  StatRow,
  TechBaseBadge,
} from '@/components/ui';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { getEraForYear } from '@/types/enums/Era';
import { parseRulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV';

/**
 * MegaMek's names for source codes that no catalog item has
 * (ISBARL3.java:56, AmmoType.java:4327 and 1417-1418, 48fcb2f64).
 */
const SOURCE_CODE_NAMES: Readonly<Record<string, string>> = {
  ISBARL3: 'Rocket Launcher 3',
  ISCruiseMissile90Ammo: 'Cruise Missile/90 Ammo',
  'ISArrowIVAir-Defense Arrow (ADA) MissilesAmmo':
    'Arrow IV Air-Defense Arrow (ADA) Missiles Ammo',
};

type Mount = NonNullable<IUnitDetails['equipment']>[number] & {
  readonly name?: string;
};
type Group = 'Weapons' | 'Ammunition' | 'Other Equipment';
const WEAPON_CATEGORIES: ReadonlySet<string> = new Set([
  'Energy',
  'Missile',
  'Ballistic',
  'Artillery',
]);
const GROUPS: readonly Group[] = ['Weapons', 'Ammunition', 'Other Equipment'];

interface IGunRow {
  readonly name: string;
  readonly group: Group;
  readonly count: number;
}

/**
 * One row per kind of mount, in the order of the file. A mount no catalog item
 * matches keeps the name its file gives.
 */
export function gunRows(mounts: readonly Mount[]): readonly IGunRow[] {
  const rows = new Map<string, IGunRow>();
  for (const { id, name: source = id } of mounts) {
    const entry = getEquipmentEntry(id);
    const size = /:SIZE:([\d.]+)$/.exec(source)?.[1];
    const name =
      (entry?.name ?? SOURCE_CODE_NAMES[source] ?? source) +
      (size ? ` (${Number(size)} t)` : '');
    const group: Group = /ammo| pods$/i.test(source)
      ? 'Ammunition'
      : !entry || WEAPON_CATEGORIES.has(entry.category)
        ? 'Weapons'
        : 'Other Equipment';
    rows.set(name, { name, group, count: (rows.get(name)?.count ?? 0) + 1 });
  }
  return Array.from(rows.values());
}

export default function GunEmplacementPage({
  unit,
  displayName,
  listHref,
}: {
  readonly unit: IUnitDetails;
  readonly displayName: string;
  readonly listHref: string;
}): React.ReactElement {
  const rows = gunRows(unit.equipment ?? []);
  // Unofficial is a source rating, not one of the app's rules levels.
  const level =
    unit.rulesLevel === 'UNOFFICIAL'
      ? 'Unofficial'
      : parseRulesLevel(unit.rulesLevel);
  return (
    <CompendiumLayout
      title={displayName}
      subtitle="A gun on a building, for look-up only"
      breadcrumbs={[{ label: 'Units', href: listHref }, { label: displayName }]}
    >
      <div className="mb-6 flex flex-wrap gap-2">
        <TechBaseBadge
          techBase={
            unit.techBase === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE
          }
        />
        <Badge variant="muted" size="sm">
          Gun Emplacement
        </Badge>
      </div>
      <StatGrid cols={2} className="mb-6">
        <CardSection asCard title="Emplacement">
          <StatList>
            <StatRow
              label="Turret"
              value={
                unit.isTurret ? 'One, turns all round' : 'None, fires forward'
              }
              mono={false}
            />
            {unit.year && <StatRow label="Year" value={unit.year} />}
            {unit.year && (
              <StatRow
                label="Era"
                value={getEraForYear(unit.year)}
                mono={false}
              />
            )}
            {level && (
              <StatRow label="Rules Level" value={level} mono={false} />
            )}
          </StatList>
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
