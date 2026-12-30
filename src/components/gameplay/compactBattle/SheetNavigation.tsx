import React, {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';

import type { WeaponNameMode } from '../weaponDisplayName';

import { battleOverlayScope } from '../HexMapDisplay/useMapInteraction.fitInsets';
import { BattleAction } from './BattleWindow';
import styles from './SheetNavigation.module.css';

interface ISheetHosts {
  readonly heading: HTMLDivElement | null;
  readonly scrollBody: React.RefObject<HTMLDivElement | null>;
}

/** Only a full, already-authorized record supplies tabs. Unknown contacts
 * and the enemy inspector keep the panel's normal heading and controls. */
export const SheetHosts = createContext<ISheetHosts | null>(null);

type Section = 'armor' | 'weapons' | 'details';

/** The name can fit when an ammo count or a second line of the location
 * does not. Count the whole row and keep it below the transparent heading. */
function visibleRows(table: HTMLElement, scroller: HTMLElement): string {
  const grid = table.querySelector<HTMLElement>('[role="table"]');
  const heading = grid
    ?.querySelector('[role="columnheader"]')
    ?.closest('[role="row"]')
    ?.getBoundingClientRect();
  if (!grid || !heading) return '';
  const frame = scroller.getBoundingClientRect();
  const top = heading.bottom;
  const bottom = frame.bottom;
  const rows = Array.from(
    table.querySelectorAll<HTMLElement>('[role="row"]:has([role="rowheader"])'),
  );
  const bounds = rows.map((row) => row.getBoundingClientRect());
  const shown = bounds.flatMap((box, index) =>
    box.top >= top - 0.5 && box.bottom <= bottom + 0.5 ? [index + 1] : [],
  );
  table.style.setProperty('--sheet-heading', heading.height + 'px');
  rows.forEach((row, index) => {
    const box = bounds[index];
    // Leave unusually tall wrapped rows scrollable even on a short screen.
    const cut =
      shown.length > 0 &&
      box.height <= bottom - top &&
      box.top < bottom &&
      box.bottom > top &&
      !shown.includes(index + 1);
    row.toggleAttribute('data-sheet-cut', cut);
    const under = box.top < top && box.bottom > frame.top;
    row.style.clipPath = under && !cut ? `inset(${top - box.top}px 0 0)` : '';
  });
  if (!shown.length || shown.length === rows.length) return '';
  const first = shown[0];
  const last = shown[shown.length - 1];
  return `${first === last ? last : first + '–' + last} of ${rows.length}${last < rows.length ? ' ↓' : ''}`;
}

function useSheetProgress(
  hosts: ISheetHosts | null,
  active: Section,
  expanded: boolean,
  content: React.RefObject<HTMLDivElement | null>,
): string {
  const [range, setRange] = useState('');
  const scrollBody = hosts?.scrollBody;
  useLayoutEffect(() => {
    const scroller = scrollBody?.current;
    const panel = content.current;
    if (!scroller || !panel) return;
    // Reset after the new readings mount. A snap point on the previous
    // list can otherwise undo a scroll issued before the tab change.
    scroller.scrollTop = 0;
    const measure = () => {
      // Details and platoon status have no rows to count. Still indicate
      // when the pilot, heat or abilities continue beyond the visible area.
      const below =
        scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 1;
      const cue = below ? '↓' : scroller.scrollTop > 1 ? '↑' : '';
      const table = panel.querySelector<HTMLElement>(
        '[data-armor-table]:not([data-armor-overview], [hidden]), [data-testid="weapons-section"]:not([hidden])',
      );
      setRange((table && visibleRows(table, scroller)) || cue);
    };
    measure();
    const resize =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    resize?.observe(scroller);
    resize?.observe(panel);
    scroller.addEventListener('scroll', measure);
    return () => {
      resize?.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [scrollBody, hosts?.heading, active, expanded, content]);
  return range;
}

/** A contact or a C3 order can occupy the same frame. Only a tabbed
 * record with no order may cover the map. Avoid invalidating the camera's
 * measurements on every progress update. */
function useRecordWindow(
  content: React.RefObject<HTMLDivElement | null>,
  scrollBody: ISheetHosts['scrollBody'] | undefined,
) {
  useLayoutEffect(() => {
    const panel = content.current?.closest<HTMLElement>(
      '[data-battle-panel="unit"]',
    );
    if (!panel) return;
    if (panel.querySelector('[data-unit-order]'))
      delete panel.dataset.unitRecord;
    else if (!panel.hasAttribute('data-unit-record'))
      panel.dataset.unitRecord = 'read-only';
  });
  useLayoutEffect(() => {
    const panel = content.current?.closest<HTMLElement>(
      '[data-battle-panel="unit"]',
    );
    if (!panel) return;
    const board = battleOverlayScope(panel);
    const round =
      board === panel
        ? null
        : board.querySelector('[data-battle-window="round"]');
    // The round bar is right-aligned on short landscape boards. Its width
    // changes with the phase, acting side and inbox. Use the space to its
    // left only when the entire heading and five taps fit there.
    const measure = () => {
      if (!round) return;
      const room =
        Math.floor(
          round.getBoundingClientRect().left -
            panel.getBoundingClientRect().left,
        ) - 4;
      panel.toggleAttribute('data-beside-round', room >= 292);
      panel.style.setProperty('--beside-round', room + 'px');
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    if (round) {
      measure();
      observer?.observe(board);
      observer?.observe(round);
    }
    return () => {
      observer?.disconnect();
      delete panel.dataset.unitRecord;
      delete panel.dataset.besideRound;
      panel.style.removeProperty('--beside-round');
    };
  }, [content, scrollBody]);
}

interface ISheetNavigationProps {
  readonly small: boolean;
  readonly armed: boolean;
  readonly hasOverview: boolean;
  readonly identity: (range?: string) => React.ReactNode;
  readonly children: (
    active: Section | null,
    names?: WeaponNameMode,
    showOverview?: boolean,
  ) => React.ReactNode;
}

/** Pin identity and navigation outside the one scrolling body. A standalone
 * sheet has no hosts and keeps its continuous document layout. */
export function SheetNavigation({
  small,
  armed,
  hasOverview,
  identity,
  children,
}: ISheetNavigationProps): React.ReactElement {
  const hosts = useContext(SheetHosts);
  const idBase = useId();
  const [active, setActive] = useState<Section>('armor');
  const [full, setFull] = useState(false);
  const [armorList, setArmorList] = useState(false);
  const onArmor = active === 'armor';
  const expanded = onArmor ? armorList : full;
  const tabs = [
    { id: 'armor', icon: 'shield', label: small ? 'Status' : 'Armor' },
    { id: 'weapons', icon: 'armament', label: 'Weapons' },
    { id: 'details', icon: 'info', label: 'Details' },
  ] as const;
  const onKeyDown = useTabKeyboardNavigation(tabs, active, (id) => {
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    change(tab.id);
    document.getElementById(idBase + '-' + id)?.focus({ preventScroll: true });
  });
  function change(section: Section) {
    if (active === section && hosts?.scrollBody.current) {
      hosts.scrollBody.current.scrollTop = 0;
    }
    setActive(section);
  }
  const content = useRef<HTMLDivElement>(null);
  useRecordWindow(content, hosts?.scrollBody);
  const range = useSheetProgress(hosts, active, expanded, content);
  if (!hosts)
    return (
      <>
        {identity()}
        {children(null)}
      </>
    );
  const { heading } = hosts;
  return (
    <>
      {identity(range)}
      {heading &&
        createPortal(
          <>
            {((onArmor && hasOverview) || (active === 'weapons' && armed)) && (
              <BattleAction
                icon="list"
                className={styles.names}
                aria-pressed={expanded}
                label={onArmor ? 'Armor List' : 'Full Names'}
                title={
                  onArmor
                    ? 'Full location names and values, damaged first'
                    : 'Full weapon and location names'
                }
                onClick={() => {
                  if (onArmor) setArmorList(!armorList);
                  else setFull(!full);
                }}
              />
            )}
            <div
              role="tablist"
              aria-label="Unit sections"
              className={styles.tabs}
              onKeyDown={onKeyDown}
            >
              {tabs.map(({ id, icon, label }) => (
                <BattleAction
                  key={id}
                  icon={icon}
                  label={label}
                  role="tab"
                  id={idBase + '-' + id}
                  aria-selected={active === id}
                  aria-controls={idBase}
                  tabIndex={active === id ? 0 : -1}
                  onClick={() => change(id)}
                />
              ))}
            </div>
          </>,
          heading,
        )}
      <div
        ref={content}
        role="tabpanel"
        id={idBase}
        aria-labelledby={idBase + '-' + active}
        className={styles.content}
      >
        {children(active, full ? 'full' : 'compact', hasOverview && !armorList)}
      </div>
    </>
  );
}
