import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';

import type { IBattleControlsProps } from './PlayableBattle';

import { SandboxMapName } from '../sandbox/SandboxMapName';
import { SandboxPanel } from '../sandbox/SandboxPanel';
import { battleUnitNames } from '../TacticalActionDock/gmAttackChoices';
import {
  EARLY_MELEE_GUIDANCE,
  turnStage,
} from '../turnSequence/turnPresentation';
import { BattleMenuPanel } from './BattleMenu';
import scrollStyles from './BattleScroll.module.css';
import { BattleScrollRim } from './BattleScrollRim';
import { battleStyles as styles } from './battleStyles';
import {
  mapGroups,
  ForecastHeading,
  GmOrderScope,
  PANEL_TITLES,
} from './BattleSurface';
import { BattleAction, BattleHeading, BattleWindow } from './BattleWindow';
import mapStyles from './MapTools.module.css';
import { RecordButton } from './RecordButton';
import { SheetHosts } from './SheetNavigation';
import sheetStyles from './SheetNavigation.module.css';
import { TeamList } from './TeamList';

/** One panel hosts edge tools, the draft and the inspector at every size. */
export function BattlePanelContent({
  game,
  panels,
  moving,
  passReason,
}: IBattleControlsProps & {
  /** The orders of a move stand in the corner (`MoveOrders`), not here. */
  readonly moving: boolean;
  readonly passReason: string | null | undefined;
}): React.ReactElement {
  const { view, dock, inspectSheet } = game;
  const [sheetHeading, setSheetHeading] = React.useState<HTMLDivElement | null>(
    null,
  );
  const [forecastHeading, setForecastHeading] =
    React.useState<HTMLDivElement | null>(null);
  const { controls, session } = view;
  const minimapLabel = controls.minimapVisible
    ? 'Hide minimap'
    : 'Show minimap';
  const { currentState } = session;
  const { surface, closeButton, scrollBody, selected, allies, dismiss } =
    panels;
  const { activeId: active, focusedId, focusUnit, inspect } = surface;
  const inCorner =
    moving && (surface.panel === 'orders' || surface.panel === 'checks');
  const elsewhere =
    inCorner ||
    (surface.standing && !surface.panel) ||
    surface.panel === 'roster' ||
    surface.panel === 'messages' ||
    surface.panel === 'goal';
  const panel = elsewhere ? null : surface.panel;
  const hasOrders = panel === 'orders';
  const gmTools = view.shellMode === 'gm';
  const flight = game.showsFlightOrders && !gmTools;
  const named = gmTools ? (view.selectedUnitId ?? active) : active;
  const [battleFor, setBattleFor] = React.useState<string | null>(null);
  const gmScope = gmTools
    ? !named || named === battleFor
      ? 'battle'
      : 'unit'
    : null;
  React.useEffect(() => {
    if (!hasOrders || battleFor !== named) setBattleFor(null);
  }, [hasOrders, named, battleFor]);
  const gmUnit = gmScope === 'unit' ? named : undefined;
  const tools = panel === 'map' || panel === 'menu';
  const phoneMenu =
    surface.phone && (tools || panel === 'equipment' || panel === 'volley');
  const slot =
    panel === 'map'
      ? Math.max(
          0,
          mapGroups(controls.view3d.active).findIndex(
            (name) => name === surface.mapSection,
          ),
        )
      : 0;
  const list =
    (phoneMenu && panel !== 'volley') ||
    // On a phone the phase bar and unit selector already identify these
    // orders. Their opener turns into the close control. The tools of a game
    // master may be for another unit, so they keep its name and their cross.
    ((surface.phone || surface.melee) && hasOrders && !gmTools) ||
    tools ||
    panel === 'team';
  const recordId = focusedId ?? active ?? view.selectedUnitId;
  const title =
    panel === 'details'
      ? view.serverBattle?.detailsLabel
      : hasOrders
        ? gmTools
          ? 'Game Master Tools'
          : flight
            ? 'Flight'
            : turnStage(currentState)
        : panel
          ? PANEL_TITLES[panel]
          : undefined;
  return (
    <BattleWindow
      at={
        panel === 'unit' || panel === 'team'
          ? 'unit'
          : hasOrders
            ? 'orders'
            : 'tools'
      }
      hidden={
        !panel ||
        panel === 'log' ||
        (surface.phone && hasOrders && panels.asking)
      }
      role={title && panel !== 'log' ? 'region' : undefined}
      aria-label={panel === 'log' ? undefined : title}
      className={`${styles.panel} ${tools || phoneMenu ? mapStyles.flyout : ''} ${tools ? styles.roundTools : ''}`}
      style={
        tools ? ({ '--tool-index': slot } as React.CSSProperties) : undefined
      }
      // The corner has the one open panel of the battle while it shows a move.
      id={elsewhere ? undefined : 'compact-battle-panel'}
      data-testid={elsewhere ? undefined : 'compact-panel'}
      data-battle-panel={panel ?? undefined}
      data-gm-tools={(hasOrders && gmTools) || undefined}
      data-phone-menu={phoneMenu || undefined}
      data-map-section={panel === 'map' ? surface.mapSection : undefined}
    >
      {hasOrders && gmTools && <span data-gm-frame="" aria-hidden="true" />}
      {panel && panel !== 'log' && !list && (
        <header className={styles.header}>
          {hasOrders && gmTools ? (
            <BattleHeading
              icon="edit"
              label={
                gmScope === 'battle'
                  ? 'Battle'
                  : named
                    ? 'GM'
                    : 'Game Master Tools'
              }
              title="Game Master Tools"
              unit={gmUnit ? battleUnitNames(session)(gmUnit) : undefined}
              fullUnit={gmUnit ? view.eventActorLookup[gmUnit] : undefined}
              side={gmUnit ? currentState.units[gmUnit]?.side : undefined}
            >
              {named && gmScope && (
                <BattleAction
                  icon={gmScope === 'unit' ? 'battle-orders' : 'mech'}
                  label={
                    gmScope === 'unit'
                      ? 'Show battle orders'
                      : 'Show unit orders'
                  }
                  onClick={() => {
                    setBattleFor(gmScope === 'unit' ? named : null);
                    if (scrollBody.current) scrollBody.current.scrollTop = 0;
                  }}
                />
              )}
            </BattleHeading>
          ) : (
            <>
              {panel === 'unit' ? (
                <>
                  <div className={sheetStyles.identity} ref={setSheetHeading} />
                  <h2>{title}</h2>
                </>
              ) : (
                <>
                  <h2>{title}</h2>
                  {panel === 'sandbox' && <SandboxMapName />}
                  {hasOrders && !flight && named && (
                    <span title={view.eventActorLookup[named]}>
                      {view.eventActorLookup[named]}
                    </span>
                  )}
                </>
              )}
            </>
          )}
          <button
            type="button"
            ref={closeButton}
            aria-label="Close panel"
            data-testid="compact-panel-close"
            onClick={dismiss}
          >
            <AppIcon name="close" className="size-5" />
          </button>
        </header>
      )}
      {(surface.phone || surface.melee) && hasOrders && !gmTools && (
        <div ref={setForecastHeading} className={styles.forecastHeading} />
      )}
      {((surface.melee && hasOrders && !gmTools) ||
        panel === 'unit' ||
        panel === 'team' ||
        panel === 'details' ||
        panel === 'sandbox' ||
        (panel === 'map' && surface.mapSection === 'View')) && (
        <BattleScrollRim key={panel} className={scrollStyles.rim} />
      )}
      <div
        data-battle-scroll
        ref={elsewhere ? undefined : scrollBody}
        className={styles.body}
      >
        {panel === 'details' && (
          <div className="flex min-w-0 flex-col gap-3 px-3">
            {view.serverBattle?.details}
          </div>
        )}
        {panel === 'team' && (
          <TeamList
            view={view}
            allies={allies}
            focusedId={focusedId}
            onFocus={controls.view3d.active ? inspect : focusUnit}
            record={
              surface.phone && recordId && !view.isHiddenFromViewer(recordId)
                ? {
                    id: recordId,
                    button: (
                      <RecordButton
                        unitName={view.eventActorLookup[recordId]}
                        open={{ onClick: () => inspect(recordId) }}
                      />
                    ),
                  }
                : undefined
            }
          />
        )}
        <div hidden={!hasOrders} className={styles.orderBody}>
          {hasOrders &&
            !gmTools &&
            !passReason &&
            isEarlyPhysical(currentState) && (
              <p className="text-tactical-text-secondary px-3 py-2 text-xs">
                {EARLY_MELEE_GUIDANCE}
              </p>
            )}
          {hasOrders && passReason && (
            <p className={styles.pass}>{passReason}</p>
          )}
          <ForecastHeading.Provider value={forecastHeading}>
            {!moving && view.planningPanel}
          </ForecastHeading.Provider>
          <GmOrderScope.Provider value={gmScope}>
            {!moving && dock}
          </GmOrderScope.Provider>
        </div>
        <div hidden={panel !== 'unit'}>
          {panel === 'unit' && (
            <SheetHosts.Provider value={{ heading: sheetHeading, scrollBody }}>
              <div data-testid="record-sheet-panel">
                {inspectSheet(selected)}
              </div>
            </SheetHosts.Provider>
          )}
        </div>
        {surface.phone && (
          <>
            <div
              ref={panels.setEquipment}
              hidden={panel !== 'equipment'}
              className={styles.phoneEquipment}
            />
          </>
        )}
        <div
          ref={panels.setShotDetails}
          hidden={panel !== 'volley'}
          className={styles.shotDetails}
        />
        <div hidden={panel !== 'map'} className={mapStyles.tools}>
          <div ref={panels.setMap} />
          {surface.mapSection === 'View' && !controls.view3d.active && (
            <button
              type="button"
              title={minimapLabel}
              aria-label={minimapLabel}
              aria-pressed={controls.minimapVisible}
              onClick={controls.handleToggleMinimap}
            >
              <AppIcon name="minimap" />
            </button>
          )}
        </div>
        {panel === 'sandbox' && (
          <SandboxPanel fullscreen={game.fullscreen} dismiss={dismiss} />
        )}
        <BattleMenuPanel game={game} panels={panels} />
      </div>
    </BattleWindow>
  );
}
