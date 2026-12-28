import React, {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';

import type { WeaponNameMode } from '../weaponDisplayName';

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

function useArmorRange(hosts: ISheetHosts | null, active: Section): string {
  const [range, setRange] = useState('');
  const scrollBody = hosts?.scrollBody;
  useLayoutEffect(() => {
    const scroller = scrollBody?.current;
    if (!scroller || active !== 'armor') return;
    const table = scroller.querySelector<HTMLElement>('[data-armor-table]');
    if (!table) return;
    const measure = () =>
      setRange(
        visibleLocations(table, scroller.getBoundingClientRect().bottom),
      );
    measure();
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
  }, [scrollBody, active]);
  return active === 'armor' ? range : '';
}

interface ISheetNavigationProps {
  readonly small: boolean;
  readonly armed: boolean;
  readonly identity: (range?: string) => React.ReactNode;
  readonly children: (
    active: Section | null,
    names?: WeaponNameMode,
  ) => React.ReactNode;
}

/** Pin identity and navigation outside the one scrolling body. A standalone
 * sheet has no hosts and keeps its continuous document layout. */
export function SheetNavigation({
  small,
  armed,
  identity,
  children,
}: ISheetNavigationProps): React.ReactElement {
  const hosts = useContext(SheetHosts);
  const idBase = useId();
  const [active, setActive] = useState<Section>('armor');
  const [full, setFull] = useState(false);
  const tabs = [
    { id: 'armor', icon: 'shield', label: small ? 'Status' : 'Armor' },
    { id: 'weapons', icon: 'weapon', label: 'Weapons' },
    { id: 'details', icon: 'info', label: 'Details' },
  ] as const;
  const onKeyDown = useTabKeyboardNavigation(tabs, active, (id) => {
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    change(tab.id);
    document.getElementById(idBase + '-' + id)?.focus({ preventScroll: true });
  });
  function change(section: Section) {
    if (hosts?.scrollBody.current) hosts.scrollBody.current.scrollTop = 0;
    setActive(section);
  }
  const range = useArmorRange(hosts, active);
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
            {active === 'weapons' && armed && (
              <BattleAction
                icon="list"
                className={styles.names}
                aria-pressed={full}
                label="Full Names"
                title="Show full weapon and location names"
                onClick={() => setFull(!full)}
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
        role="tabpanel"
        id={idBase}
        aria-labelledby={idBase + '-' + active}
        className={styles.content}
      >
        {children(active, full ? 'full' : 'compact')}
      </div>
    </>
  );
}
