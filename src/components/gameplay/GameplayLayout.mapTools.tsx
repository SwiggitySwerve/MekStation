/** @spec openspec/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { ITacticalLensState } from '@/hooks/gameplay/useTacticalLensState';

import { AppIcon } from '@/components/ui/AppIcon';
import { LENS_PRESETS } from '@/types/gameplay/TacticalLensInterfaces';

import { ShellSlot, useTacticalShell } from './TacticalCommandShell';
import { TacticalLensControls } from './TacticalLensControls';

export type GameplayLayoutLensState = Pick<
  ITacticalLensState,
  'activeLens' | 'setActiveLens' | 'lensIntensity' | 'setLensIntensity'
>;

interface IGameplayMapToolsProps {
  readonly lensState: GameplayLayoutLensState;
  readonly eventLog: React.ReactNode;
  readonly logCollapsed: boolean;
  readonly onLogCollapsedChange: (collapsed: boolean) => void;
}

/** A shared corner for the desktop map's view settings and battle history. */
export function GameplayMapTools({
  lensState,
  eventLog,
  logCollapsed,
  onLogCollapsedChange,
}: IGameplayMapToolsProps): React.ReactElement {
  const { state, updateState } = useTacticalShell();
  const expanded = logCollapsed && !state.leftTrayCollapsed;
  const lensButton = React.useRef<HTMLButtonElement>(null);
  const lensLabel = LENS_PRESETS.find(
    ({ id }) => id === lensState.activeLens,
  )?.label;

  React.useEffect(() => {
    if (!logCollapsed && !state.leftTrayCollapsed) {
      updateState({ leftTrayCollapsed: true });
    }
  }, [logCollapsed, state.leftTrayCollapsed, updateState]);

  const lensArea = React.useRef<HTMLDivElement>(null);

  // Escape closes the open panel. Focus returns to the lens toggle only when
  // it was in the lens tray; the floating log restores its own toggle and has
  // already handled Escape from inside its panel.
  const closePanel = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (expanded) {
      updateState({ leftTrayCollapsed: true });
      if (lensArea.current?.contains(event.target as Node))
        lensButton.current?.focus();
    } else if (!logCollapsed) {
      onLogCollapsedChange(true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      className="bg-surface-deep/95 text-text-theme-primary border-border-theme absolute top-4 left-4 z-10 flex items-start rounded-lg border shadow-lg backdrop-blur-sm"
      data-map-fit-inset
      onKeyDown={closePanel}
    >
      <ShellSlot id="left-tray" ownerId="TacticalLensControls">
        <div ref={lensArea} className="contents">
          <button
            ref={lensButton}
            type="button"
            onClick={() => {
              onLogCollapsedChange(true);
              updateState({ leftTrayCollapsed: expanded });
            }}
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide map lenses' : 'Show map lenses'}
            title={expanded ? 'Hide map lenses' : 'Show map lenses'}
            data-testid="left-tray-toggle"
            className={`border-border-theme hover:bg-surface-raised focus-visible:outline-accent flex min-h-11 cursor-pointer items-center gap-2 rounded-l-lg border-r px-3 text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 ${lensLabel ? 'text-accent' : ''}`}
          >
            <AppIcon name="filter" size="inline" aria-hidden="true" />
            {lensLabel ?? 'Lenses'}
            <AppIcon
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size="inline"
              aria-hidden="true"
            />
          </button>
          {expanded && (
            <TacticalLensControls
              activeLens={lensState.activeLens}
              onLensChange={lensState.setActiveLens}
              lensIntensity={lensState.lensIntensity}
              onIntensityChange={lensState.setLensIntensity}
              className="bg-surface-base border-border-theme absolute top-full left-0 mt-2 w-72 rounded-lg border shadow-2xl"
            />
          )}
        </div>
      </ShellSlot>
      {eventLog}
    </div>
  );
}
