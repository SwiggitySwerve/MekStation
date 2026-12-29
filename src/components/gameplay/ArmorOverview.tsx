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
import { RemainingPoints, remainingPointsLabel } from './RemainingPoints';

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

function torsoEdge(location: string) {
  if (location === 'left_torso') return 'left';
  if (location === 'right_torso') return 'right';
  return undefined;
}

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
      <table
        role="table"
        aria-label="Armor and structure by location"
        className={styles.matrix}
      >
        <colgroup>
          <col className={styles.axis} />
          <col span={rows.length} />
        </colgroup>
        <thead>
          <tr role="row">
            <td role="cell" />
            {rows.map(({ location, label, destroyed }) => (
              <th
                scope="col"
                key={location}
                aria-label={label}
                title={destroyed ? label + ' destroyed' : label}
                aria-describedby={destroyed ? loss : undefined}
                data-lost={destroyed || undefined}
                data-torso-edge={torsoEdge(location)}
              >
                {recordSheetWeaponLocationLabels(location, isQuad).short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {readings.map(([label, field, capacity]) => (
            <tr role="row" key={field}>
              <th scope="row" role="rowheader" aria-label={label}>
                {label === 'Structure' ? 'Struct.' : label}
              </th>
              {rows.map((row) => {
                const current = row[field];
                const max = row[capacity];
                const lost = row.destroyed || undefined;
                if (current === undefined || max === undefined)
                  return (
                    <td
                      role="cell"
                      aria-label="No rear armor"
                      key={row.location}
                      data-torso-edge={torsoEdge(row.location)}
                      data-lost={lost}
                    />
                  );
                const type = field === 'structure' ? 'structure' : 'armor';
                const location =
                  row.location + (field === 'rearArmor' ? '_rear' : '');
                const value = remainingPointsLabel(current, max);
                return (
                  <td
                    key={location}
                    role="cell"
                    aria-label={value}
                    title={value}
                    data-testid={`location-${type}-${location}`}
                    data-torso-edge={torsoEdge(row.location)}
                    data-lost={lost}
                    data-breached={
                      (current === 0 && pointsLost(current, max) && !lost) ||
                      undefined
                    }
                  >
                    <RemainingPoints
                      current={current}
                      max={max}
                      flashCount={hits[row.location]}
                      flashDelayMs={field === 'structure' ? 400 : 0}
                      overview={lost ? 'lost' : 'reading'}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
