/**
 * What the automatic steps passed over since the last choice, why they
 * stopped, and the switch that turns them off.
 */
import React, { useId, useMemo, useState } from 'react';

import type { IFormattedEvent } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading, LogRow } from '@/components/ui/Log';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { plural } from '@/utils/formatting/plural';

import type { IAutomaticSteps } from './useAutomaticSteps';

import { EVENT_ICON_NAMES } from '../battleLog/BattleLogRow';
import { BattleLogWords } from '../battleLog/BattleLogWords';
import { formatEvent } from '../EventLogDisplay.formatters';
import { getIconColor, getPhaseDisplayName } from '../EventLogDisplay.helpers';

const BUTTON =
  'text-tactical-text hover:bg-tactical-surface-hover focus-visible:outline-tactical-primary min-h-11 min-w-11 rounded-md px-3 text-xs font-semibold focus-visible:outline-2';

export function AutomaticStepsStrip({
  steps,
  skipped,
  stoppedBy,
  names,
  weaponNames,
}: IAutomaticSteps & {
  readonly names: Record<string, string>;
  readonly weaponNames: Record<string, string>;
}): React.ReactElement | null {
  const listId = useId();
  // Open lists close with their run, so a new run never opens one by itself.
  const start = skipped[0]?.sequence ?? null;
  const [openRun, setOpenRun] = useState<number | null>(null);
  // A run that then stops for a reason is shown again with it.
  const run = [start, ...stoppedBy].join('/');
  const [dismissed, setDismissed] = useState<string | null>(null);
  const turnOff = useTacticalSettingsStore((s) => s.setAutomaticSteps);
  const open = start !== null && openRun === start;
  const groups = useMemo(() => {
    if (!open) return [];
    const byPhase: { title: string; key: number; lines: IFormattedEvent[] }[] =
      [];
    for (const event of skipped) {
      const title = `Turn ${event.turn} · ${getPhaseDisplayName(event.phase)}`;
      if (byPhase.at(-1)?.title !== title)
        byPhase.push({ title, key: event.sequence, lines: [] });
      byPhase.at(-1)!.lines.push(formatEvent(event, weaponNames, names));
    }
    return byPhase;
  }, [open, skipped, weaponNames, names]);

  if (steps === 0 && stoppedBy.length === 0) return null;
  if (dismissed === run) return null;
  const count = plural(steps, 'automatic step');
  return (
    <section
      aria-label="Automatic Steps"
      data-testid="automatic-steps"
      // While closed, a phone draws it as a tool button (CompactBattle.module.css)
      // and the map frames the units clear of it.
      data-folded={(!open && stoppedBy.length === 0) || undefined}
      data-map-fit-inset={open ? undefined : ''}
      className="bg-tactical-surface/95 border-tactical-border-strong text-tactical-text pointer-events-auto flex max-h-full min-h-0 max-w-full flex-col rounded-lg border text-sm shadow-lg"
    >
      <div role="status">
        {stoppedBy.length > 0 ? (
          <div className="px-3 pt-2">
            <p className="text-tactical-warning font-semibold">
              Automatic steps stopped
            </p>
            <ul>
              {stoppedBy.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="sr-only">{count} taken</p>
        )}
      </div>
      <div className="flex items-center" data-buttons>
        {skipped.length > 0 && (
          <button
            type="button"
            className={BUTTON}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpenRun(open ? null : start)}
          >
            <AppIcon
              name={open ? 'chevron-down' : 'chevron-right'}
              size="inline"
            />{' '}
            <span data-words>Skipped Events (</span>
            {skipped.length}
            <span data-words>)</span>
          </button>
        )}
        <button
          type="button"
          className={BUTTON}
          aria-label="Dismiss"
          onClick={() => setDismissed(run)}
        >
          <AppIcon name="close" size="inline" />
        </button>
      </div>
      <div
        id={listId}
        hidden={!open}
        // A long run scrolls inside the strip, by keyboard too.
        tabIndex={open ? 0 : undefined}
        role="region"
        aria-label="Skipped Events"
        className="min-h-0 overflow-y-auto overscroll-contain px-3"
      >
        <p className="text-tactical-text-secondary mb-2 text-xs">
          {count} taken since your last choice.
        </p>
        {groups.map(({ title, key, lines }) => (
          <div key={key} className="mb-2">
            <LogHeading>{title}</LogHeading>
            <ul>
              {lines.map(({ icon, text }, index) => (
                // Lines repeat; a run only ever grows at its end.
                <li key={index}>
                  <LogRow
                    icon={EVENT_ICON_NAMES[icon]}
                    iconClassName={getIconColor(icon)}
                    text={<BattleLogWords text={text} />}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {open && (
        <button
          type="button"
          className={`${BUTTON} border-tactical-border border-t text-left`}
          onClick={() => turnOff(false)}
        >
          Turn Off Automatic Steps
        </button>
      )}
    </section>
  );
}
