/**
 * Camera choices only. The turn queue continues to own the acting unit.
 * One tab stop: arrows, Home, End and a typed first letter move between
 * allies without moving the camera; Enter or a tap focuses the camera.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React, { useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import {
  deriveUnitStatus,
  railStatusLabel,
} from '../TacticalTurnRail/TacticalTurnRail.status';
import styles from './CompactBattle.module.css';
import teamStyles from './TeamList.module.css';

interface ITeamListProps {
  readonly view: Pick<
    IGameplayLayoutViewProps,
    'session' | 'phaseQueueProjection'
  >;
  readonly allies: ReadonlySet<string>;
  readonly focusedId: string | null;
  readonly compact?: boolean;
  readonly onFocus: (id: string) => void;
}

function nextIndex(
  key: string,
  index: number,
  names: readonly string[],
): number | null {
  const count = names.length;
  if (key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key.length !== 1 || !key.trim()) return null;
  const letter = key.toLowerCase();
  for (let step = 1; step <= count; step++) {
    const candidate = (index + step) % count;
    if (names[candidate].toLowerCase().startsWith(letter)) return candidate;
  }
  return null;
}

export function TeamList({
  view,
  allies,
  focusedId,
  onFocus,
  compact,
}: ITeamListProps): React.ReactElement {
  const { session, phaseQueueProjection: queue } = view;
  const units = session.units.filter((unit) => allies.has(unit.id));
  const labels = shortUnitLabels(units, compact ? 'pill' : 'rail');
  const list = useRef<HTMLUListElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const ids = units.map((unit) => unit.id);
  const tabStop =
    [cursor, focusedId, queue.activeUnitId].find(
      (id): id is string => id !== null && ids.includes(id),
    ) ?? ids[0];

  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[tabindex="0"]');
    if (typeof current?.scrollIntoView === 'function')
      current.scrollIntoView({ block: 'nearest' });
    // Only when the list opens; later moves keep the browser's own scrolling.
  }, []);

  if (!units.length) return <p className="p-3">No allies on the map.</p>;

  const onKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = ids.indexOf(
      (event.target as HTMLElement).getAttribute('data-unit-id') ?? '',
    );
    if (index < 0) return;
    const target = nextIndex(
      event.key,
      index,
      units.map((unit) => unit.name),
    );
    if (target === null) return;
    event.preventDefault();
    setCursor(ids[target]);
    list.current
      ?.querySelectorAll<HTMLElement>('button[data-unit-id]')
      [target]?.focus();
  };

  return (
    <ul ref={list} className={styles.teamList} onKeyDown={onKeyDown}>
      {units.map(({ id, name }) => {
        const status = deriveUnitStatus(id, queue, session.currentState.units);
        const summary = railStatusLabel(
          { status, prone: session.currentState.units[id]?.prone === true },
          queue.phase,
        );
        const focused = focusedId === id;
        const short = labels.get(id);
        const label =
          short && !name.includes(short) ? name + ' · ' + short : name;
        return (
          <li key={id}>
            <button
              type="button"
              className={teamStyles.item}
              data-unit-id={id}
              tabIndex={id === tabStop ? 0 : -1}
              aria-pressed={focused}
              aria-current={status === 'active' ? 'true' : undefined}
              aria-label={
                (focused ? 'Show battlefield from ' : 'Focus on ') +
                label +
                ', ' +
                summary
              }
              onFocus={() => setCursor(id)}
              onClick={() => onFocus(id)}
            >
              <AppIcon
                name={focused ? 'location' : 'mech'}
                className="size-5 shrink-0"
              />
              <span>{compact ? (short ?? name) : label}</span>
              <span
                className={compact ? 'sr-only' : teamStyles.status}
                data-status={status}
              >
                {summary}
              </span>
              {status === 'active' && (
                <span className={styles.activeDot} aria-hidden="true" />
              )}
              {status === 'completed' && <AppIcon name="check" size="inline" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
