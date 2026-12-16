import type React from 'react';

import type { IRailUnit } from './TacticalTurnRail.types';

import { FORCE_LABEL_CLASS, FORCE_RULE_CLASS } from './TacticalTurnRail.tokens';

interface ForceGroupProps {
  readonly id: 'allied' | 'opposing' | 'unassigned';
  readonly label: string;
  readonly units: readonly IRailUnit[];
  readonly renderUnit: (unit: IRailUnit) => React.ReactNode;
}

export function ForceGroup(props: ForceGroupProps): React.ReactElement {
  const { id, label, units, renderUnit } = props;
  const terminalCount = (status: IRailUnit['status']): number =>
    units.filter((unit) => unit.status === status).length;
  const eliminatedCount = terminalCount('destroyed');
  const withdrawnCount = terminalCount('withdrawn');
  const operationalCount = units.length - eliminatedCount - withdrawnCount;
  const labelId = `rail-force-${id}-label`;

  return (
    <section
      className="grid min-h-0 min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-center overflow-hidden"
      data-testid={`rail-force-${id}`}
      data-operational-count={operationalCount}
      data-eliminated-count={eliminatedCount}
      data-withdrawn-count={withdrawnCount}
      aria-labelledby={labelId}
    >
      <div
        className={`flex min-h-0 flex-col justify-center border-l-2 py-0.5 pr-2 pl-2 ${FORCE_RULE_CLASS[id]}`}
      >
        <span
          id={labelId}
          className={`text-[10.5px] leading-tight font-bold tracking-[0.1em] uppercase ${FORCE_LABEL_CLASS[id]}`}
          data-testid={`rail-force-${id}-label`}
        >
          {label}
        </span>
        <span className="text-tactical-text-secondary text-[10.5px] leading-tight tabular-nums">
          {operationalCount} operational
          {units.length > 2 && (
            <span className="text-tactical-text-muted lg:hidden">
              {' '}
              · Swipe →
            </span>
          )}
        </span>
        {(eliminatedCount > 0 || withdrawnCount > 0) && (
          <span className="text-tactical-text-muted truncate text-[10.5px] leading-tight tabular-nums">
            {eliminatedCount > 0 ? `${eliminatedCount} eliminated` : ''}
            {eliminatedCount > 0 && withdrawnCount > 0 ? ' · ' : ''}
            {withdrawnCount > 0 ? `${withdrawnCount} withdrawn` : ''}
          </span>
        )}
      </div>
      <div
        className="flex min-w-0 [scrollbar-width:thin] items-center gap-1 overflow-x-auto py-0.5 pr-1"
        data-testid={`rail-force-${id}-list`}
        role="list"
        aria-labelledby={labelId}
      >
        {units.length === 0 && (
          <span
            role="listitem"
            className="text-tactical-text-muted px-1 text-xs"
          >
            No units
          </span>
        )}
        {units.map((unit) => (
          <div key={unit.id} role="listitem" className="flex-shrink-0">
            {renderUnit(unit)}
          </div>
        ))}
      </div>
    </section>
  );
}
