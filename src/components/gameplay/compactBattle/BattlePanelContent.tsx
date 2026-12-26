import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase, GameStatus } from '@/types/gameplay';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';

import type { ComposerNextStep } from '../MovementIntentComposer/movementDecision';
import type { IBattleControlsProps } from './PlayableBattle';

import { ArrivalOrders } from '../ArrivalOrders';
import { viewerSideOf } from '../GameplayLayout.types';
import { PassActivation } from '../TacticalTurnRail/PassActivation';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import {
  EARLY_MELEE_GUIDANCE,
  turnInstruction,
  turnStage,
} from '../turnSequence/turnPresentation';
import { BattleLayoutToggle } from './BattleLayoutToggle';
import { BattleMenu } from './BattleMenu';
import { COMPACT_MAP_GROUPS, PANEL_TITLES } from './BattleSurface';
import styles from './CompactBattle.module.css';
import mapStyles from './MapTools.module.css';
import move from './MoveTools.module.css';
import { TeamList } from './TeamList';

const movementTools = [
  { slot: 'ledger', label: 'Movement Cost', word: 'Cost', icon: 'list' },
  { slot: 'posture', label: 'Posture', word: 'Posture', icon: 'mech' },
  { slot: 'actions', label: 'Unit Actions', word: 'Actions', icon: 'settings' },
  { slot: 'legend', label: 'Movement Key', word: 'Key', icon: 'info' },
] as const;

/** One panel hosts edge tools, the draft and the inspector at every size. */
export function BattlePanelContent({
  game,
  panels,
  direct,
  moveStep,
  passReason,
  roster,
}: IBattleControlsProps & {
  readonly direct: boolean;
  readonly moveStep?: ComposerNextStep;
  readonly passReason: string | null | undefined;
  readonly roster: React.ReactNode;
}): React.ReactElement {
  const { view, dock, passControl, inspectSheet, fullscreen } = game;
  const { compact, controls, session } = view;
  const { currentState } = session;
  const finished = currentState.status === GameStatus.Completed;
  const {
    surface,
    closeButton,
    scrollBody,
    selected,
    allies,
    dismiss,
    openHelp,
  } = panels;
  const { panel, activeId: active, focusedId, focusUnit, inspect } = surface;
  const hasOrders = panel === 'orders';
  const gmTools = view.shellMode === 'gm';
  const named = gmTools ? (view.selectedUnitId ?? active) : active;
  const tools = panel === 'map' || panel === 'menu';
  const goal = shownBattleGoal(
    currentState,
    session.config.turnLimit,
    viewerSideOf(view),
  );
  const slot =
    panel === 'map'
      ? COMPACT_MAP_GROUPS.findIndex((name) => name === surface.mapSection) + 1
      : 0;
  const list =
    tools || panel === 'roster' || panel === 'team' || panel === 'checks';
  const movement = hasOrders && !!moveStep;
  const quick = movement && !panels.movementTool;
  const detail = movement && !quick;
  const holding = moveStep === 'plot-or-stay';
  const moreId = React.useId();
  const moreLabel = quick ? 'More movement options' : 'Back to movement';
  const recordId = focusedId ?? active ?? view.selectedUnitId;
  const capability =
    view.composerDockContext?.active &&
    view.composerDockContext.unit?.id === recordId
      ? view.composerDockContext.capability
      : null;
  const title =
    panel === 'details'
      ? view.serverBattle?.detailsLabel
      : hasOrders
        ? gmTools
          ? 'Game Master Tools'
          : turnStage(currentState)
        : panel
          ? PANEL_TITLES[panel]
          : undefined;
  return (
    <section
      hidden={!panel || panel === 'log' || (movement && surface.turning)}
      aria-label={panel === 'log' ? undefined : title}
      className={`${styles.panel} ${tools || quick || detail ? styles.roundTools : ''} ${tools ? mapStyles.flyout : quick ? move.strip : detail ? move.details : ''}`}
      style={
        tools ? ({ '--tool-index': slot } as React.CSSProperties) : undefined
      }
      id="compact-battle-panel"
      data-testid="compact-panel"
      data-battle-panel={panel ?? undefined}
      data-map-label-inset={
        (finished && (panel === 'unit' || panel === 'roster')) || undefined
      }
      data-round-commit={quick || undefined}
      data-map-section={panel === 'map' ? surface.mapSection : undefined}
    >
      {!list && (
        <header className={styles.header}>
          {movement ? (
            <>
              {detail &&
                movementTools.map(({ slot, label, word, icon }) => (
                  <button
                    type="button"
                    key={slot}
                    aria-label={label}
                    title={label}
                    aria-expanded={panels.movementTool === slot}
                    aria-controls={moreId + '-' + slot}
                    onClick={() => panels.toggleOrders(slot)}
                  >
                    <AppIcon name={icon} className="size-5" />
                    <span data-button-word>{word}</span>
                  </button>
                ))}
              <button
                type="button"
                title={moreLabel}
                aria-label={moreLabel}
                aria-expanded={!quick}
                aria-controls={moreId}
                onClick={() => panels.toggleOrders()}
              >
                <AppIcon
                  name={quick ? 'more' : 'arrow-left'}
                  className="size-5"
                />
                <span data-button-word>{quick ? 'More' : 'Back'}</span>
              </button>
            </>
          ) : (
            <>
              <h2>{title}</h2>
              {hasOrders && named && (
                <span>{view.eventActorLookup[named]}</span>
              )}
            </>
          )}
          {finished && panel === 'unit' && (
            <button
              type="button"
              className={styles.jumpArmor}
              onClick={() => {
                const body = scrollBody.current;
                const armor =
                  body?.querySelector<HTMLElement>('[data-armor-table]');
                if (!body || !armor) return;
                // Scroll only the sheet. scrollIntoView also scrolls the
                // clipped panel and takes its close button off screen.
                body.scrollTop +=
                  armor.getBoundingClientRect().top -
                  body.getBoundingClientRect().top -
                  6;
                armor.focus({ preventScroll: true });
              }}
            >
              Armor{' '}
              <AppIcon name="arrow-down" size="inline" aria-hidden="true" />
            </button>
          )}
          {!movement && (
            <button
              type="button"
              ref={closeButton}
              aria-label="Close panel"
              data-testid="compact-panel-close"
              onClick={dismiss}
            >
              <AppIcon name="close" className="size-5" />
            </button>
          )}
        </header>
      )}
      <div ref={scrollBody} className={styles.body}>
        {panel === 'details' && (
          <div className="flex min-w-0 flex-col gap-3 p-2">
            {view.serverBattle?.details}
          </div>
        )}
        {panel === 'team' && (
          <>
            <TeamList
              view={view}
              allies={allies}
              focusedId={focusedId}
              onFocus={controls.view3d.active ? inspect : focusUnit}
            />
            {view.phoneLayout &&
              recordId &&
              !view.isHiddenFromViewer(recordId) && (
                <button
                  type="button"
                  data-testid="compact-unit"
                  className={styles.record}
                  aria-label={`Inspect ${view.eventActorLookup[recordId]}`}
                  onClick={() => inspect(recordId)}
                >
                  <AppIcon name="document" className="size-4" />
                  <span>
                    Record
                    {capability && (
                      <small>
                        W{capability.walkMP} R{capability.runMP} J
                        {capability.jumpMP}
                      </small>
                    )}
                  </span>
                </button>
              )}
          </>
        )}
        <div
          hidden={!hasOrders || (movement && !quick)}
          className={styles.orderBody}
        >
          {hasOrders &&
            !gmTools &&
            !passReason &&
            isEarlyPhysical(currentState) && (
              <p className="text-tactical-text-secondary px-3 py-2 text-xs">
                {EARLY_MELEE_GUIDANCE}
              </p>
            )}
          {view.planningPanel}
          {dock}
        </div>
        <div
          ref={panels.setChecks}
          hidden={panel !== 'checks'}
          className={move.checks}
        />
        <div
          id={moreId}
          hidden={!hasOrders || quick}
          className={detail ? move.secondary : move.orderTools}
        >
          <div
            id={moreId + '-ledger'}
            hidden={detail && panels.movementTool !== 'ledger'}
            ref={panels.setLedger}
            className={move.ledger}
          />
          <div
            id={moreId + '-posture'}
            hidden={detail && panels.movementTool !== 'posture'}
            ref={panels.setPosture}
          />
          <div
            id={moreId + '-actions'}
            hidden={detail && panels.movementTool !== 'actions'}
            ref={panels.setActions}
            className={move.actions}
          />
          <div
            id={moreId + '-legend'}
            hidden={detail && panels.movementTool !== 'legend'}
            ref={panels.setLegend}
            className={move.legend}
          />
        </div>
        {compact &&
          passControl &&
          currentState.phase !== GamePhase.WeaponAttack && (
            <div
              className={styles.pass}
              hidden={
                !hasOrders ||
                (quick && !holding) ||
                (detail && panels.movementTool !== 'actions')
              }
            >
              {passReason && <p className="mb-2 text-sm">{passReason}</p>}
              <PassActivation
                control={passControl}
                expanded
                iconOnly={movement}
              />
            </div>
          )}
        <div hidden={panel !== 'roster'} className={styles.roster}>
          {roster}
          {finished && currentState.battleMorale && (
            <div className={styles.moraleCaption}>Morale</div>
          )}
          {/* The pill that opens this list cuts long text off. Below the list: on a
              short screen the units and their morale fill the panel. */}
          <p data-testid="battle-goal-full">
            <strong>{goal.label}</strong>
            {goal.standing && <span>{goal.standing}</span>}
          </p>
          {controls.arrival && (
            <ArrivalOrders arrival={controls.arrival} onPick={dismiss} />
          )}
          {!finished && !compact && panel === 'roster' && (
            <p>
              {passReason ?? turnInstruction(currentState, viewerSideOf(view))}
            </p>
          )}
          {!compact && view.phaseAdvanceControl?.disabledReason && (
            <p>{view.phaseAdvanceControl.disabledReason}</p>
          )}
        </div>
        <div hidden={panel !== 'unit'}>
          {panel === 'unit' &&
            (compact ? (
              inspectSheet(selected)
            ) : (
              <div data-testid="record-sheet-panel">
                {inspectSheet(selected)}
              </div>
            ))}
        </div>
        <div hidden={panel !== 'map'} className={mapStyles.tools}>
          <div ref={panels.setMap} />
          {surface.mapSection === 'View' && !controls.view3d.active && (
            <button
              type="button"
              title={controls.minimapVisible ? 'Hide minimap' : 'Show minimap'}
              aria-label={
                controls.minimapVisible ? 'Hide minimap' : 'Show minimap'
              }
              aria-pressed={controls.minimapVisible}
              onClick={controls.handleToggleMinimap}
            >
              <AppIcon name="minimap" />
            </button>
          )}
        </div>
        <div hidden={panel !== 'menu'} className={mapStyles.actions}>
          <BattleMenu
            additionalActions={
              view.serverBattle && (
                <button
                  type="button"
                  className="min-h-11 rounded-md px-3 text-left"
                  aria-label={view.serverBattle.detailsLabel}
                  title={view.serverBattle.detailsLabel}
                  onClick={(event) =>
                    panels.show('details', event.currentTarget)
                  }
                >
                  <AppIcon name="document" className="inline-block size-4" />
                </button>
              )
            }
            fullscreen={fullscreen}
            open={panel === 'menu'}
            onHelp={openHelp}
          />
          {controls.battleLayout && (
            <BattleLayoutToggle control={controls.battleLayout} />
          )}
          <div className={mapStyles.danger} ref={panels.setMenu} />
        </div>
      </div>
      <div
        hidden={!hasOrders || (movement && !holding && moveStep !== 'lock-in')}
        className={`${styles.commit} ${move.commit}`}
        ref={direct ? undefined : panels.setCommit}
      />
    </section>
  );
}
