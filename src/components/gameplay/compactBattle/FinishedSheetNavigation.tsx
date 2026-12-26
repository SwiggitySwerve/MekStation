import React, { useLayoutEffect, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { PANEL_TITLES } from './BattleSurface';
import styles from './CompactBattle.module.css';

/** Only count rows that clear the sticky headings and the bottom edge. */
function visibleLocations(armor: HTMLElement, bottom: number): string {
  const top = armor
    .querySelector('[role="columnheader"]')
    ?.getBoundingClientRect().bottom;
  if (top === undefined) return '';
  const rows = Array.from(armor.querySelectorAll('[role="rowheader"]'));
  const shown = rows.flatMap((row, index) => {
    const box = row.getBoundingClientRect();
    return box.top >= top && box.bottom <= bottom ? [index + 1] : [];
  });
  if (!shown.length || shown.length === rows.length) return '';
  const first = shown[0];
  const last = shown[shown.length - 1];
  return `${first === last ? last : first + '–' + last} of ${rows.length}${last < rows.length ? ' ↓' : ''}`;
}

/** Read only what the viewer's sheet rendered. A contact or rough enemy
 * inspector has no armor table and keeps the ordinary heading. */
export function FinishedSheetNavigation({
  scrollBody,
}: {
  readonly scrollBody: React.RefObject<HTMLDivElement | null>;
}): React.ReactElement {
  const [summary, setSummary] = useState<{
    name: string;
    team: string;
    side?: string;
    range: string;
  } | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollBody.current;
    const table = scroller?.querySelector<HTMLElement>('[data-armor-table]');
    if (!scroller || !table) return;
    const measure = () => {
      const frame = scroller.getBoundingClientRect();
      const atArmor =
        scroller.scrollTop > 0 &&
        table.getBoundingClientRect().top <= frame.top + 8;
      if (!atArmor) {
        setSummary(null);
        return;
      }
      const name =
        scroller.querySelector('[data-testid="record-sheet-unit-name"]')
          ?.textContent ?? PANEL_TITLES.unit;
      const badge = scroller.querySelector<HTMLElement>(
        '[data-testid="record-sheet-side-badge"]',
      );
      const team = badge?.textContent ?? '';
      const side = badge?.dataset.side;
      const range = visibleLocations(table, frame.bottom);
      setSummary((old) =>
        old?.range === range &&
        old.name === name &&
        old.team === team &&
        old.side === side
          ? old
          : { name, team, side, range },
      );
    };
    const resize =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    resize?.observe(scroller);
    resize?.observe(table);
    scroller.addEventListener('scroll', measure);
    return () => {
      resize?.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [scrollBody]);
  const atArmor = summary !== null;
  return (
    <>
      {atArmor ? (
        <h2 className={styles.sheetIdentity}>
          {summary.name}
          <small>
            {summary.team && <b data-side={summary.side}>{summary.team}</b>}
            {summary.range}
          </small>
        </h2>
      ) : (
        <h2>{PANEL_TITLES.unit}</h2>
      )}
      <button
        type="button"
        className={styles.jumpArmor}
        aria-label={atArmor ? 'Back to Pilot' : 'Armor'}
        onClick={() => {
          const scroller = scrollBody.current;
          const section =
            scroller?.querySelector<HTMLElement>('[data-armor-table]');
          if (!scroller || !section) return;
          if (atArmor) {
            scroller.scrollTop = 0;
            return;
          }
          // Keep the close button fixed. scrollIntoView also scrolls the panel.
          scroller.scrollTop +=
            section.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top -
            6;
          section.focus({ preventScroll: true });
        }}
      >
        {atArmor ? 'Pilot' : 'Armor'}
        <AppIcon
          name={atArmor ? 'arrow-up' : 'arrow-down'}
          size="inline"
          aria-hidden="true"
        />
      </button>
    </>
  );
}
