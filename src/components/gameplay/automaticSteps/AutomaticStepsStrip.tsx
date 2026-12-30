/**
 * What the automatic steps passed over since the last choice, why they
 * stopped, and the switch that turns them off.
 */
import React, { useId, useLayoutEffect, useMemo, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { plural } from '@/utils/formatting/plural';

import type { IAutomaticSteps } from './useAutomaticSteps';

import { BattleLogRow } from '../battleLog/BattleLogRow';
import { type IReplayLogRow, replayLog } from '../battleLog/replayLogRows';
import { roundLabel } from '../battleLog/roundLabel';
import { battleWindowClass } from '../compactBattle/BattleWindow';
import { getPhaseDisplayName } from '../EventLogDisplay.helpers';

const BUTTON =
  'text-tactical-text hover:bg-tactical-text/10 focus-visible:outline-tactical-text-strong min-h-11 min-w-11 rounded-control px-3 text-xs font-semibold focus-visible:outline-2';

/** One stop reason, "name: what", with the icon of a standard "what". The name
 * is never read for words. */
function StopReason({
  reason,
}: {
  readonly reason: string;
}): React.ReactElement {
  const cut = reason.lastIndexOf(': ') + 2;
  const name = reason.slice(0, cut);
  const what = reason.slice(cut);
  if (what === 'Unit destroyed')
    return (
      <>
        {name}
        <KindSign kind="destroyed" word={what} />
      </>
    );
  if (what === 'Pilot wounded')
    return (
      <>
        {name}
        <KindSign kind="wounded" word={what} />
      </>
    );
  if (what.endsWith(' lost'))
    return (
      <>
        {name}
        {what.slice(0, -' lost'.length)}{' '}
        <KindSign kind="destroyed" word="lost" />
      </>
    );
  return <>{reason}</>;
}

export function AutomaticStepsStrip({
  steps,
  skipped,
  stoppedBy,
  names,
  weaponNames,
  onFolded,
}: IAutomaticSteps & {
  readonly names: Record<string, string>;
  readonly weaponNames: Record<string, string>;
  /** Told when the strip folds, unfolds, appears folded or goes away. */
  readonly onFolded: (folded: boolean) => void;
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
    const byPhase: { title: string; key: number; lines: IReplayLogRow[] }[] =
      [];
    const rows = replayLog(skipped, names, weaponNames).flatMap(
      (turn) => turn.rows,
    );
    for (const row of rows) {
      const event = skipped[row.first];
      const title = `${roundLabel(event.turn)} · ${getPhaseDisplayName(event.phase)}`;
      if (byPhase.at(-1)?.title !== title)
        byPhase.push({ title, key: event.sequence, lines: [] });
      byPhase.at(-1)!.lines.push(row);
    }
    return byPhase;
  }, [open, skipped, weaponNames, names]);

  const shown = (steps > 0 || stoppedBy.length > 0) && dismissed !== run;
  const folded = shown && !open && stoppedBy.length === 0;
  useLayoutEffect(() => onFolded(folded), [folded, onFolded]);

  if (!shown) return null;
  const count = plural(steps, 'automatic step');
  return (
    <section
      aria-label="Automatic Steps"
      data-testid="automatic-steps"
      // While closed, a phone draws it as a tool button (BattleNotices.module.css)
      // and the map frames the units clear of it.
      data-folded={folded || undefined}
      data-map-fit-inset={open ? undefined : ''}
      className={`${battleWindowClass} text-tactical-text-strong pointer-events-auto flex max-h-full min-h-0 max-w-full flex-col text-sm`}
    >
      <div role="status">
        {stoppedBy.length > 0 ? (
          <div className="px-3 pt-2">
            <p className="text-tactical-warning font-semibold">
              Automatic steps stopped
            </p>
            <ul>
              {stoppedBy.map((reason) => (
                <li key={reason}>
                  <StopReason reason={reason} />
                </li>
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
              {lines.map((row) => (
                <li key={row.id}>
                  <BattleLogRow row={row} showRoll />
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
