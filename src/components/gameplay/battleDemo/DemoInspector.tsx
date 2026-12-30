/** Side inspector for the guided battle: a step timeline and a live roster.
 */
import React, { useRef, useState } from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import type { IDemoPlayback, IDemoScenario } from './types';

import styles from './DemoActionLine.module.css';
import { DemoEffectPicker, DemoTimelinePanel } from './DemoInspector.timeline';
import { DemoUnitsPanel } from './DemoInspector.units';

export enum DemoInspectorTab {
  Timeline = 'timeline',
  Units = 'units',
}

const TABS: readonly {
  readonly id: DemoInspectorTab;
  readonly label: string;
  readonly icon: AppIconName;
}[] = [
  { id: DemoInspectorTab.Timeline, label: 'Timeline', icon: 'list' },
  { id: DemoInspectorTab.Units, label: 'Units', icon: 'mech' },
];

export interface IDemoInspectorProps {
  readonly scenario: IDemoScenario;
  readonly playback: IDemoPlayback;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly initialTab?: DemoInspectorTab;
  readonly onReview?: (index: number) => void;
}

export function DemoInspector({
  scenario,
  playback,
  selectedId,
  onSelect,
  initialTab = DemoInspectorTab.Timeline,
  onReview = playback.playStep,
}: IDemoInspectorProps): React.ReactElement {
  const [tab, setTab] = useState<DemoInspectorTab>(initialTab);
  // A new selection from the map surfaces that unit; adjust during render so
  // the roster appears in the same commit as the selection.
  const [seenSelectedId, setSeenSelectedId] = useState(selectedId);
  if (selectedId !== seenSelectedId) {
    setSeenSelectedId(selectedId);
    if (selectedId !== null) setTab(DemoInspectorTab.Units);
  }

  const baseId = React.useId();
  const turn = scenario.steps[playback.index]?.turn;
  const tabRefs = useRef<Partial<Record<DemoInspectorTab, HTMLButtonElement>>>(
    {},
  );
  const tabId = (id: DemoInspectorTab) => `${baseId}-tab-${id}`;
  const panelId = (id: DemoInspectorTab) => `${baseId}-panel-${id}`;

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const current = TABS.findIndex((t) => t.id === tab);
    const next =
      event.key === 'ArrowRight'
        ? (current + 1) % TABS.length
        : event.key === 'ArrowLeft'
          ? (current - 1 + TABS.length) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? TABS.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    const target = TABS[next].id;
    setTab(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <section
      aria-label="Battle Inspector"
      className="border-tactical-border text-tactical-text @container flex h-full min-h-0 w-full flex-col overflow-hidden lg:border-l"
    >
      <div className={styles.toolbar}>
        <div
          role="tablist"
          aria-label="Inspector View"
          className="flex shrink-0"
        >
          {TABS.map(({ id, label, icon }) => {
            const selected = id === tab;
            return (
              <button
                key={id}
                ref={(node) => {
                  if (node) tabRefs.current[id] = node;
                }}
                type="button"
                title={label}
                aria-label={label}
                role="tab"
                id={tabId(id)}
                aria-selected={selected}
                aria-controls={panelId(id)}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={onTabKeyDown}
                className={`focus-visible:ring-tactical-text-strong inline-flex size-[44px] items-center justify-center p-0! transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset ${
                  selected
                    ? 'text-tactical-text-strong border-b-2 border-current'
                    : 'text-tactical-text-muted hover:text-tactical-text-strong'
                }`}
              >
                <AppIcon name={icon} size="control" />
              </button>
            );
          })}
        </div>
        {turn != null && <span className={styles.turn}>Turn {turn}</span>}
        <DemoEffectPicker scenario={scenario} playback={playback} />
      </div>
      {TABS.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          id={panelId(id)}
          aria-labelledby={tabId(id)}
          hidden={id !== tab}
          className="min-h-0 flex-1"
        >
          {id === DemoInspectorTab.Timeline ? (
            <DemoTimelinePanel
              scenario={scenario}
              playback={playback}
              visible={tab === id}
            />
          ) : (
            <DemoUnitsPanel
              scenario={scenario}
              playback={playback}
              selectedId={selectedId}
              onSelect={onSelect}
              onReview={onReview}
              visible={tab === id}
            />
          )}
        </div>
      ))}
    </section>
  );
}
