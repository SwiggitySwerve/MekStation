import React, { useId } from 'react';

import type { IUnitGameState } from '@/types/gameplay';

import type {
  IRecordSheetLocationRow,
  RecordSheetLocationProjection,
} from './recordSheetLiveFacts';

import styles from './ArmorOverview.module.css';
import { ArmorSilhouette } from './ArmorSilhouette';
import { pointsLost } from './recordSheet.helpers';
import { recordSheetWeaponLocationLabels } from './recordSheetLiveFacts';
import { RemainingPoints } from './RemainingPoints';

// Read across the shoulders in the same order as the figure. The detailed
// list keeps its separate damage-first ordering.
const COLUMNS = [
  'head',
  'left_arm',
  'left_torso',
  'center_torso',
  'right_torso',
  'right_arm',
  'left_leg',
  'center_leg',
  'right_leg',
] as const;

/** A partial record can still supply rows. It cannot supply a damage map:
 * the row adapter also uses zero for a missing individual reading. */
export function armorOverviewRows(
  locations: RecordSheetLocationProjection,
  state: IUnitGameState,
  maxArmor: Record<string, number>,
  maxStructure: Record<string, number>,
): readonly IRecordSheetLocationRow[] | undefined {
  if (locations.status !== 'available' || state.combatState) return;
  const ordered: IRecordSheetLocationRow[] = [];
  for (const key of COLUMNS) {
    if (key === 'center_leg' && !state.isTripod) continue;
    const row = locations.rows.find((entry) => entry.location === key);
    if (!row) return;
    const readings = [
      state.armor[key],
      maxArmor[key],
      state.structure[key],
      maxStructure[key],
    ];
    if (row.rearArmor !== undefined) {
      readings.push(state.armor[key + '_rear'], maxArmor[key + '_rear']);
    }
    if (!readings.every(Number.isFinite)) return;
    ordered.push(row);
  }
  return ordered;
}

const readings = [
  ['Front', 'armor', 'maxArmor'],
  ['Rear', 'rearArmor', 'maxRearArmor'],
  ['Structure', 'structure', 'maxStructure'],
] as const;

interface IArmorOverviewProps {
  readonly rows: readonly IRecordSheetLocationRow[];
  readonly hits: Readonly<Record<string, number>>;
  readonly isQuad?: boolean;
  readonly isTripod?: boolean;
}

export function ArmorOverview({
  rows,
  hits,
  isQuad,
  isTripod,
}: IArmorOverviewProps): React.ReactElement {
  const loss = useId();
  return (
    <div className={styles.overview}>
      <span hidden id={loss}>
        Location destroyed
      </span>
      <div className={styles.figure}>
        <ArmorSilhouette rows={rows} isQuad={isQuad} isTripod={isTripod} />
      </div>
      <div
        role="table"
        aria-label="Armor and structure by location"
        className={styles.matrix}
      >
        <div role="row">
          <span role="cell" />
          {rows.map(({ location, label, destroyed }) => (
            <span
              role="columnheader"
              key={location}
              aria-label={label}
              title={destroyed ? label + ' destroyed' : label}
              aria-describedby={destroyed ? loss : undefined}
              data-lost={destroyed || undefined}
            >
              <span className={styles.code}>
                {location === 'center_leg'
                  ? 'CL'
                  : recordSheetWeaponLocationLabels(location, isQuad).short}
              </span>
              <span className={styles.name}>{label}</span>
            </span>
          ))}
        </div>
        {readings.map(([label, field, capacity]) => (
          <div role="row" key={field}>
            <span role="rowheader" aria-label={label}>
              {label === 'Structure' ? 'Struct.' : label}
            </span>
            {rows.map((row) => {
              const current = row[field];
              const max = row[capacity];
              if (current === undefined || max === undefined)
                return (
                  <span
                    role="cell"
                    aria-label="No rear armor"
                    key={row.location}
                  />
                );
              const type = field === 'structure' ? 'structure' : 'armor';
              const location =
                row.location + (field === 'rearArmor' ? '_rear' : '');
              const damaged = pointsLost(current, max);
              return (
                <span
                  key={location}
                  role="cell"
                  data-testid={`location-${type}-${location}`}
                  data-breached={
                    (damaged && current === 0 && !row.destroyed) || undefined
                  }
                >
                  <RemainingPoints
                    current={current}
                    max={max}
                    flashCount={hits[row.location]}
                    flashDelayMs={field === 'structure' ? 400 : 0}
                    overview
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
