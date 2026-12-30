/**
 * Camera choices only. The turn queue continues to own the acting unit.
 * One tab stop: arrows, Home, End and a typed first letter move between
 * allies without moving the camera; Enter or a tap focuses the camera.
 */
import React, { useEffect, useRef, useState } from 'react';

import { SideMark } from '@/components/multiplayer/SideMark';
import { AppIcon } from '@/components/ui/AppIcon';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { useBattleViewer } from '../battleSidesContext';
import { sideLook } from '../sideLook';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import {
  deriveUnitStatus,
  railStatusLabel,
} from '../TacticalTurnRail/TacticalTurnRail.status';
import { pilotInName } from '../unitDesignNames';
import { battleStyles as styles } from './battleStyles';
import teamStyles from './TeamList.module.css';

interface ITeamListProps {
  readonly view: Pick<
    IGameplayLayoutViewProps,
    'session' | 'phaseQueueProjection'
  >;
  readonly allies: ReadonlySet<string>;
  readonly focusedId: string | null;
  readonly record?: { readonly id: string; readonly button: React.ReactNode };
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
  record,
}: ITeamListProps): React.ReactElement {
  const { session, phaseQueueProjection: queue } = view;
  const viewer = useBattleViewer();
  const units = session.units.filter((unit) => allies.has(unit.id));
  const labels = shortUnitLabels(units, 'pill');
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

  if (!units.length)
    return (
      <>
        {record?.button}
        <p className="p-3">No allies on the map.</p>
      </>
    );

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
      {record && !allies.has(record.id) && <li>{record.button}</li>}
      {units.map((unit) => {
        const { id, name, side, playedBy } = unit;
        const status = deriveUnitStatus(id, queue, session.currentState.units);
        const summary = railStatusLabel(
          { status, prone: session.currentState.units[id]?.prone === true },
          queue.phase,
        );
        const focused = focusedId === id;
        const look = sideLook(side, viewer);
        const short = labels.get(id);
        const pilot = pilotInName(unit);
        const label =
          short && !name.includes(short) ? name + ' · ' + short : name;
        return (
          <li key={id}>
            <button
              type="button"
              className={teamStyles.item}
              data-unit-id={id}
              data-side={side}
              style={status === 'active' ? { color: look.ink } : undefined}
              tabIndex={id === tabStop ? 0 : -1}
              aria-pressed={focused}
              aria-current={status === 'active' ? 'true' : undefined}
              aria-label={
                (focused ? 'Show battlefield from ' : 'Focus on ') +
                label +
                (playedBy ? ', played by the computer' : '') +
                ', ' +
                summary
              }
              onFocus={() => setCursor(id)}
              onClick={() => onFocus(id)}
            >
              <AppIcon
                name={focused ? 'location' : 'mech'}
                className={`size-5 shrink-0 ${look.textClass}`}
              />
              <span>
                {short ?? name}
                {playedBy && ' (AI)'}
                {pilot && (
                  <small className="text-text-theme-secondary block">
                    {pilot}
                  </small>
                )}
              </span>
              <span className="sr-only" data-status={status}>
                {summary}
              </span>
              {status === 'active' && <SideMark side={side} compact />}
              {status === 'completed' && <AppIcon name="check" size="inline" />}
            </button>
            {record?.id === id && record.button}
          </li>
        );
      })}
    </ul>
  );
}
