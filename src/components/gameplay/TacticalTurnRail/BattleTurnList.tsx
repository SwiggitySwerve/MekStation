import React from 'react';

import { MoraleIndicator } from '@/components/gameplay/MoraleIndicator';
import { AppIcon } from '@/components/ui/AppIcon';

import type { ForceTone } from './TacticalTurnRail.tokens';
import type {
  IRailUnit,
  TacticalTurnRailProps,
} from './TacticalTurnRail.types';

import styles from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
import { BattleRow } from '../compactBattle/BattleWindow';
import { forceSummary, type IRailForce } from './TacticalTurnRail.forces';

interface IListForce extends Omit<IRailForce, 'side'> {
  readonly side: IRailUnit['side'];
  readonly units: readonly IRailUnit[];
}

interface IBattleTurnList extends Pick<
  TacticalTurnRailProps,
  'projection' | 'battleMorale' | 'className'
> {
  readonly label: string;
  readonly shown: boolean;
  readonly pendingIds: readonly string[];
  readonly forces: readonly IListForce[];
  readonly unassigned: readonly IRailUnit[];
  readonly renderToken: (unit: IRailUnit, tone: ForceTone) => React.ReactNode;
}

/** One list in queue order or one complete side. Inspecting a side must
 * never pick a different actor, including when a viewer changes seats. */
export function BattleTurnList({
  projection,
  label,
  pendingIds,
  shown: expandedPanel,
  forces,
  unassigned,
  renderToken,
  battleMorale,
  className,
}: IBattleTurnList): React.ReactElement {
  // Undefined opens the viewer's side when nobody owes an order.
  // Null is an explicit tap to collapse that side.
  const [open, setOpen] = React.useState<string | null>();
  React.useEffect(() => {
    if (!expandedPanel) setOpen(undefined);
  }, [expandedPanel]);
  const listId = React.useId();
  const groups: readonly IListForce[] = unassigned.length
    ? [
        ...forces,
        {
          id: 'unassigned',
          tone: 'unassigned',
          name: 'Unassigned',
          side: null,
          units: unassigned,
        },
      ]
    : forces;
  const byId = new Map(
    groups.flatMap((group) =>
      group.units.map((unit) => [unit.id, { unit, group }] as const),
    ),
  );
  const pending = pendingIds.flatMap((id) => byId.get(id) ?? []);
  const selected =
    open === undefined && !pending.length
      ? groups.find((group) => group.units.length)
      : groups.find((group) => group.id === open);
  const shown = selected
    ? selected.units.map((unit) => ({ unit, group: selected }))
    : pending;
  return (
    <div
      className={className}
      data-testid="tactical-turn-rail"
      data-floating-roster
      data-phase={projection.phase}
      role="region"
      aria-label={label}
    >
      <div data-testid="rail-token-strip">
        <BattleRow data-battle-sides="">
          {groups.map((group) => {
            const expanded = selected === group;
            const text = group.name + ' ' + group.units.length;
            const summary = forceSummary(group.units);
            const summaryId = listId + '-' + group.id;
            return (
              <div
                data-force-heading=""
                data-tone={group.tone}
                data-side={group.side}
                data-testid={'rail-force-' + group.id}
                className={group.colorClass}
                key={group.id}
              >
                <button
                  type="button"
                  aria-controls={listId}
                  aria-expanded={expanded}
                  aria-label={text}
                  aria-describedby={summaryId}
                  title={[text, group.note, summary]
                    .filter(Boolean)
                    .join(' · ')}
                  onClick={(event) => {
                    // A selected unit can disappear when the list changes.
                    event.currentTarget.focus({ preventScroll: true });
                    setOpen(expanded ? null : group.id);
                  }}
                >
                  <span>{text}</span>
                  <AppIcon
                    name={expanded ? 'chevron-up' : 'chevron-down'}
                    size="inline"
                  />
                </button>
                <span hidden id={summaryId}>
                  {summary}
                </span>
                {group.side &&
                  battleMorale &&
                  (battleMorale[group.side] ?? 'STEADY') !== 'STEADY' && (
                    <MoraleIndicator
                      battleMorale={battleMorale}
                      sideOrder={[group.side]}
                      sideLabels={{ [group.side]: group.name }}
                    />
                  )}
              </div>
            );
          })}
        </BattleRow>
        <div className={styles.turns}>
          <BattleScrollRim className={styles.rim} count={shown.length} />
          <div
            id={listId}
            data-testid={'rail-force-' + (selected?.id ?? 'pending') + '-list'}
            role="list"
            aria-label={
              selected ? selected.name + ' Force' : 'Units left to act'
            }
          >
            {shown.map(({ unit, group }) => (
              <div className={group.colorClass} role="listitem" key={unit.id}>
                {renderToken(unit, group.tone)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
