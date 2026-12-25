/**
 * Damage Matrix Component
 * Displays a grid showing unit-to-unit damage totals from combat events.
 * Rows represent attackers, columns represent targets.
 */

import { useMemo } from 'react';

import type { IGameEvent } from '@/types/gameplay';
import type { IQuickGameUnit } from '@/types/quickgame/QuickGameInterfaces';

import { AppIcon } from '@/components/ui/AppIcon';
import { DataTable, type DataColumn } from '@/components/ui/DataTable';
import {
  projectDamageMatrix,
  UNATTRIBUTED_DAMAGE_SOURCE,
} from '@/utils/gameplay/combatStatistics';

export interface DamageMatrixProps {
  readonly events: readonly IGameEvent[];
  readonly units: readonly IQuickGameUnit[];
}

/** An attacker, or null for what each target received in all. */
type MatrixRow = string | null;

const EDGE = 'border-border-theme @min-[34rem]:border';
const VALUE = `${EDGE} @min-[34rem]:text-center`;
const UNATTRIBUTED_LABEL = 'Unattributed';
const UNATTRIBUTED_TITLE = 'Damage with no recorded source';

function getUnitName(
  unitId: string,
  unitMap: ReadonlyMap<string, IQuickGameUnit>,
): string {
  if (unitId === UNATTRIBUTED_DAMAGE_SOURCE) return UNATTRIBUTED_LABEL;
  const unit = unitMap.get(unitId);
  return unit?.name ?? unitId;
}

function Figure({ value }: { readonly value: number }): React.ReactElement {
  return <span className="font-mono">{value || '—'}</span>;
}

export function DamageMatrix({
  events,
  units,
}: DamageMatrixProps): React.ReactElement {
  const unitMap = useMemo(() => {
    const map = new Map<string, IQuickGameUnit>();
    for (const unit of units) {
      map.set(unit.instanceId, unit);
    }
    return map;
  }, [units]);

  const { matrix, totalDealt, totalReceived, inferredTotal } = useMemo(
    () => projectDamageMatrix(events),
    [events],
  );

  const attackerIds = useMemo(() => Array.from(matrix.keys()), [matrix]);
  const targetIds = useMemo(() => {
    const targets = new Set<string>();
    for (const targetMap of Array.from(matrix.values())) {
      for (const targetId of Array.from(targetMap.keys())) {
        targets.add(targetId);
      }
    }
    return Array.from(targets);
  }, [matrix]);

  const grandTotal = useMemo(() => {
    let total = 0;
    for (const dealt of Array.from(totalDealt.values())) {
      total += dealt;
    }
    return total;
  }, [totalDealt]);

  if (matrix.size === 0) {
    return (
      <div className="text-text-theme-muted py-8 text-center">
        <AppIcon
          name="check-circle"
          size="hero"
          className="mx-auto mb-3 opacity-50"
        />
        <p className="text-lg font-medium">No Damage Dealt</p>
        <p className="text-text-theme-secondary mt-1 text-sm">
          No combat damage was recorded in this battle.
        </p>
      </div>
    );
  }

  const damageTo = (row: MatrixRow, targetId: string): number =>
    (row === null ? totalReceived : matrix.get(row))?.get(targetId) ?? 0;
  const columns: readonly DataColumn<MatrixRow>[] = [
    {
      key: 'attacker',
      header: 'Attacker ↓ / Target →',
      rowHeader: true,
      cell: (row) =>
        row === null ? 'Total Received' : getUnitName(row, unitMap),
      cellProps: (row) => ({
        className:
          row === null
            ? `${EDGE} bg-surface-deep font-bold text-cyan-400`
            : `${EDGE} bg-surface-base text-text-theme-secondary font-semibold`,
        title:
          row === UNATTRIBUTED_DAMAGE_SOURCE ? UNATTRIBUTED_TITLE : undefined,
      }),
      className: '@min-[34rem]:sticky left-0 z-10',
    },
    ...targetIds.map((targetId): DataColumn<MatrixRow> => {
      const name = getUnitName(targetId, unitMap);
      return {
        key: targetId,
        header: name,
        blockLabel: `Damage to ${name}`,
        cell: (row) => <Figure value={damageTo(row, targetId)} />,
        cellProps: (row) => {
          const damage = damageTo(row, targetId);
          const own = row === targetId;
          const tone =
            row === null
              ? 'bg-surface-deep font-bold text-cyan-400'
              : own
                ? 'bg-surface-raised text-text-theme-muted'
                : damage > 0
                  ? 'bg-surface-base/50 text-text-theme-primary'
                  : 'bg-surface-base/30 text-text-theme-secondary';
          return {
            // A block names only the units that were hit.
            className: `${VALUE} ${tone} ${damage > 0 ? '' : '@max-[34rem]:hidden'}`,
            'data-testid': own ? 'self-damage-cell' : undefined,
          };
        },
      };
    }),
    {
      key: 'dealt',
      header: 'Total Dealt',
      cell: (row) => (
        <Figure
          value={row === null ? grandTotal : (totalDealt.get(row) ?? 0)}
        />
      ),
      cellProps: (row) => ({
        className: `${VALUE} bg-surface-deep font-bold ${row === null ? 'text-text-theme-primary' : 'text-amber-400'}`,
      }),
    },
  ];

  return (
    <div data-testid="damage-matrix">
      <DataTable
        label="Damage Matrix"
        blocks
        columns={columns}
        rows={[...attackerIds, null]}
        rowKey={(attackerId) => attackerId ?? 'total'}
        className="border-collapse"
      />
      {inferredTotal > 0 && (
        <p
          className="text-text-theme-muted mt-2 text-xs"
          data-testid="damage-matrix-inferred-note"
        >
          {inferredTotal} damage credited from the recorded hit that immediately
          preceded it; the damage events did not name a source.
        </p>
      )}
    </div>
  );
}
