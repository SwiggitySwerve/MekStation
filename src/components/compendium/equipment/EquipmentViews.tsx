/**
 * Equipment View Components (Grid, List, Table)
 * Using centralized colors from equipmentColors.ts
 */
import Link from 'next/link';

import type { DataColumn } from '@/components/ui';
import type { IEquipmentItem } from '@/types/equipment';

import { Badge, DataTable, TechBaseBadge } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  equipmentTechLabel,
  troopLabel,
} from '@/utils/equipment/equipmentTechSide';
import { plural } from '@/utils/formatting/plural';

import { getEquipmentDisplayColors } from './equipment.helpers';
import { fixedAmount, weaponDamage, weaponRangeText } from './weaponFacts';

export interface EquipmentEntry extends Pick<
  IEquipmentItem,
  | 'damage'
  | 'ranges'
  | 'ammoPerTon'
  | 'variableEquipmentId'
  | 'allowedUnitTypes'
> {
  id: string;
  name: string;
  category?: EquipmentCategory;
  techBase?: TechBase;
  sharedTechBase?: true;
  rulesLevel?: RulesLevel;
  weight?: number;
  criticalSlots?: number;
  heat?: number;
  costCBills?: number;
  introductionYear?: number;
}

interface ViewProps {
  equipment: EquipmentEntry[];
}

/** The technology, and the troops when only they carry the item. */
function OwnerBadges({ eq }: { eq: EquipmentEntry }): React.ReactElement {
  const troop = troopLabel(eq);
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {troop && (
        <Badge variant="slate" size="sm">
          {troop}
        </Badge>
      )}
      {eq.techBase && (
        <TechBaseBadge
          techBase={eq.techBase}
          sharedTechBase={eq.sharedTechBase}
        />
      )}
    </span>
  );
}

// Grid View - Compact cards (max 3 columns)
export function EquipmentGridView({
  equipment,
}: ViewProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {equipment.map((eq) => {
        const colors = getEquipmentDisplayColors(eq.category, eq.name);
        const damage = weaponDamage(eq)?.short;
        const range = weaponRangeText(eq);

        return (
          <Link
            prefetch={false}
            key={eq.id}
            href={`/compendium/equipment/${encodeURIComponent(eq.id)}`}
          >
            <div className="group bg-surface-base/40 border-border-theme-subtle/50 hover:bg-surface-base/60 hover:border-accent/50 cursor-pointer rounded-lg border p-3 transition-all">
              {/* Header row */}
              <div className="mb-2 flex items-start justify-between gap-2">
                <h3 className="text-text-theme-primary group-hover:text-accent/90 line-clamp-1 text-sm leading-tight font-medium">
                  {eq.name}
                </h3>
                <OwnerBadges eq={eq} />
              </div>

              {/* Stats row - compact inline */}
              <div className="text-text-theme-secondary mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {fixedAmount(eq.weight, eq) !== undefined && (
                  <span>
                    <span className="text-text-theme-primary/80 font-mono">
                      {eq.weight}
                    </span>
                    t
                  </span>
                )}
                {fixedAmount(eq.criticalSlots, eq) !== undefined && (
                  <span>
                    <span className="text-text-theme-primary/80 font-mono">
                      {eq.criticalSlots}
                    </span>{' '}
                    slots
                  </span>
                )}
                {damage && (
                  <span>
                    <span className="font-mono text-cyan-400">{damage}</span>{' '}
                    dmg
                  </span>
                )}
                {eq.heat !== undefined && (
                  <span>
                    <span className="text-accent font-mono">{eq.heat}</span>{' '}
                    heat
                  </span>
                )}
                {range && (
                  <span>
                    <span className="text-text-theme-primary/80 font-mono">
                      {range}
                    </span>{' '}
                    range
                  </span>
                )}
              </div>

              {/* Category badge - using centralized colors */}
              {colors && (
                <Badge
                  variant={
                    colors.badgeVariant as
                      | 'rose'
                      | 'amber'
                      | 'sky'
                      | 'violet'
                      | 'fuchsia'
                      | 'slate'
                      | 'yellow'
                      | 'teal'
                      | 'emerald'
                      | 'lime'
                      | 'red'
                  }
                  size="sm"
                >
                  {colors.label}
                </Badge>
              )}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

// List View - Ultra compact rows
export function EquipmentListView({
  equipment,
}: ViewProps): React.ReactElement {
  return (
    <div className="space-y-1">
      {equipment.map((eq) => {
        const colors = getEquipmentDisplayColors(eq.category, eq.name);
        const damage = weaponDamage(eq)?.short;
        const range = weaponRangeText(eq);
        const slots = fixedAmount(eq.criticalSlots, eq);

        return (
          <Link
            prefetch={false}
            key={eq.id}
            href={`/compendium/equipment/${encodeURIComponent(eq.id)}`}
          >
            <div className="bg-surface-base/30 hover:bg-surface-base/50 hover:border-border-theme-subtle/50 group flex cursor-pointer items-center gap-3 rounded border border-transparent px-3 py-2 transition-all">
              {/* Category indicator bar - using centralized colors */}
              {colors && (
                <div
                  className={`h-8 w-0.5 rounded-full ${colors.indicatorBg}`}
                />
              )}

              {/* Name */}
              <span className="text-text-theme-primary group-hover:text-accent/90 min-w-0 flex-1 truncate text-sm">
                {eq.name}
              </span>

              {/* Quick stats */}
              <div className="text-text-theme-muted hidden flex-shrink-0 items-center gap-3 text-xs sm:flex">
                {fixedAmount(eq.weight, eq) !== undefined && (
                  <span className="font-mono">{eq.weight} t</span>
                )}
                {slots !== undefined && (
                  <span className="font-mono">{plural(slots, 'slot')}</span>
                )}
                {damage && (
                  <span className="font-mono text-cyan-500">{damage} dmg</span>
                )}
                {eq.heat !== undefined && (
                  <span className="text-accent font-mono">{eq.heat} heat</span>
                )}
                {range && <span className="font-mono">{range} range</span>}
              </div>

              {/* Badges */}
              <div className="flex flex-shrink-0 items-center gap-1.5">
                {colors && (
                  <Badge
                    variant={
                      colors.badgeVariant as
                        | 'rose'
                        | 'amber'
                        | 'sky'
                        | 'violet'
                        | 'fuchsia'
                        | 'slate'
                        | 'yellow'
                        | 'teal'
                        | 'emerald'
                        | 'lime'
                        | 'red'
                    }
                    size="sm"
                  >
                    {colors.label}
                  </Badge>
                )}
                <OwnerBadges eq={eq} />
              </div>

              {/* Arrow */}
              <AppIcon
                name="chevron-right"
                size="inline"
                className="text-border-theme group-hover:text-text-theme-secondary flex-shrink-0"
              />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/**
 * The table's columns, what a weapon does first, so that a phone shows it
 * without scrolling sideways. The name is the link to the equipment's page.
 */
const EQUIPMENT_COLUMNS: readonly DataColumn<EquipmentEntry>[] = [
  {
    key: 'name',
    header: 'Name',
    cell: (eq) => (
      <Link
        prefetch={false}
        href={`/compendium/equipment/${encodeURIComponent(eq.id)}`}
        // The Tech column is outside the link, so the link's name carries it too.
        aria-label={`Open ${eq.name} equipment details${eq.techBase ? ` (${[equipmentTechLabel({ ...eq, techBase: eq.techBase }), troopLabel(eq)].filter(Boolean).join(', ')})` : ''}`}
        data-testid={`equipment-table-link-${eq.id}`}
        className="text-text-theme-primary hover:text-accent focus-visible:ring-accent flex min-h-6 items-center rounded-sm font-medium focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11"
      >
        {eq.name}
      </Link>
    ),
  },
  {
    key: 'type',
    header: 'Type',
    cell: (eq) => {
      const colors = getEquipmentDisplayColors(eq.category, eq.name);
      return (
        colors && (
          <Badge
            variant={
              colors.badgeVariant as
                | 'rose'
                | 'amber'
                | 'sky'
                | 'violet'
                | 'fuchsia'
                | 'slate'
                | 'yellow'
                | 'teal'
                | 'emerald'
                | 'lime'
                | 'red'
            }
            size="sm"
          >
            {colors.label}
          </Badge>
        )
      );
    },
  },
  {
    key: 'damage',
    header: 'Damage',
    numeric: true,
    cell: (eq) => (
      <span className="text-cyan-400">{weaponDamage(eq)?.short ?? '-'}</span>
    ),
  },
  {
    key: 'heat',
    header: 'Heat',
    numeric: true,
    cell: (eq) => <span className="text-accent">{eq.heat ?? '-'}</span>,
  },
  {
    key: 'range',
    header: 'Range (S/M/L)',
    numeric: true,
    cell: (eq) => weaponRangeText(eq) ?? '-',
  },
  {
    key: 'minimum',
    header: 'Min Range',
    numeric: true,
    cell: (eq) => eq.ranges?.minimum || '-',
  },
  {
    key: 'shots',
    header: 'Shots/Ton',
    numeric: true,
    cell: (eq) => eq.ammoPerTon || '-',
  },
  {
    key: 'weight',
    header: 'Weight',
    numeric: true,
    cell: (eq) => fixedAmount(eq.weight, eq) ?? 'Varies',
  },
  {
    key: 'slots',
    header: 'Slots',
    numeric: true,
    cell: (eq) => fixedAmount(eq.criticalSlots, eq) ?? 'Varies',
  },
  {
    key: 'tech',
    header: 'Tech',
    cell: (eq) => <OwnerBadges eq={eq} />,
  },
];

// Table View - Compact data table
export function EquipmentTableView({
  equipment,
}: ViewProps): React.ReactElement {
  return (
    <div className="bg-surface-base/30 border-border-theme-subtle/50 overflow-hidden rounded-lg border">
      <DataTable
        label="Equipment"
        columns={EQUIPMENT_COLUMNS}
        rows={equipment}
        rowKey={(eq) => eq.id}
      />
    </div>
  );
}
