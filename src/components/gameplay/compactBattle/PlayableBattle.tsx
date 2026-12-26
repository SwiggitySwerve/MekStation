/**
 * One live board stays mounted as the space for controls changes. Only the
 * HUD and the floating controls adapt to the available width and height.
 */
import React, { useEffect, useId, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { TacticalTurnRailProps } from '../TacticalTurnRail';
import type { IBattleFullscreen } from './useBattleFullscreen';

import { ArrivalPickPrompt } from '../ArrivalOrders';
import { AutomaticStepsStrip } from '../automaticSteps/AutomaticStepsStrip';
import { GameplayTopBand } from '../GameplayLayout.topBand';
import { HotkeyHelpOverlay } from '../help/HotkeyHelpOverlay';
import { movementDecision } from '../MovementIntentComposer/movementDecision';
import {
  attackPassLabel,
  attackPassReason,
} from '../turnSequence/turnPresentation';
import { BattleControls, passStandsInRow } from './BattleControls';
import { BattlePanelContent } from './BattlePanelContent';
import { BattleSurface } from './BattleSurface';
import styles from './CompactBattle.module.css';
import { MapMenuProvider } from './MapMenu';
import { useBattlePanels, type IBattlePanels } from './useBattlePanels';
import { useBattleShots } from './useBattleShots';

export interface IPlayableBattleProps {
  readonly fullscreen: IBattleFullscreen;
  readonly view: IGameplayLayoutViewProps;
  readonly board: React.ReactNode;
  readonly dock: React.ReactNode;
  readonly inspectSheet: (id: string | null) => React.ReactNode;
  readonly turnBar: React.ReactNode;
  readonly choosing: boolean;
  readonly passControl: TacticalTurnRailProps['passControl'];
  readonly history: React.ReactNode;
}

export interface IBattleControlsProps {
  readonly game: IPlayableBattleProps;
  readonly panels: IBattlePanels;
}

function BattleRoster({
  game,
  panels,
}: IBattleControlsProps): React.ReactElement {
  const { view } = game;
  const { session, playerSide } = view;
  const { canFocus, focusUnit, inspect } = panels.surface;
  const selectFromRoster = (id: string | null) => {
    if (!id) return;
    if (view.shellMode === 'gm') {
      view.onUnitSelect(id);
      return;
    }
    if (canFocus(id)) focusUnit(id);
    else if (
      session.currentState.status === GameStatus.Active &&
      session.currentState.phase === GamePhase.WeaponAttack &&
      session.currentState.units[id]?.side !== playerSide
    )
      view.onUnitSelect(id);
    else inspect(id);
  };
  return (
    <GameplayTopBand
      rosterOnly
      projection={view.phaseQueueProjection}
      session={session}
      shellMode={view.shellMode}
      playerSide={playerSide}
      isHiddenFromViewer={view.isHiddenFromViewer}
      selectedUnitId={view.selectedUnitId}
      onUnitSelect={selectFromRoster}
      onInspectDestroyed={
        session.currentState.status === GameStatus.Completed
          ? inspect
          : undefined
      }
      isNarrow={false}
      drawerOpen={false}
      onToggleDrawer={view.onToggleDrawer}
    />
  );
}

export function PlayableBattle(game: IPlayableBattleProps): React.ReactElement {
  const { view, board, history, turnBar, choosing } = game;
  const {
    compact,
    controls,
    session,
    phaseQueueProjection: queue,
    playerSide,
  } = view;
  useBattleViewport(!controls.battleLayout?.showNavigation);
  const panels = useBattlePanels(view, choosing);
  const shots = useBattleShots(view);
  const summaryId = useId();
  const centerOnActive = useTacticalSettingsStore(
    (settings) => settings.centerOnActiveUnit,
  );
  const { centerOnUnit, locatedUnitIds } = controls;
  const located = queue.activeUnitId && locatedUnitIds.has(queue.activeUnitId);
  const activation = [
    session.currentState.turn,
    session.currentState.phase,
    queue.activeUnitId,
  ].join('/');
  useEffect(() => {
    if (centerOnActive && located && queue.activeUnitId)
      centerOnUnit(queue.activeUnitId);
    // Once for each activation, not again as the unit moves.
  }, [centerOnActive, centerOnUnit, activation, located, queue.activeUnitId]);
  const [feedback, setFeedback] = useState<HTMLDivElement | null>(null);
  const [news, setNews] = useState<HTMLDivElement | null>(null);
  const [systems, setSystems] = useState<HTMLDivElement | null>(null);
  const [stepsFolded, setStepsFolded] = useState(false);
  const { surface, show, setCommit } = panels;
  const { panel, activeId: active, focusedId } = surface;
  const { currentState } = session;
  const finished = currentState.status === GameStatus.Completed;
  const passReason = attackPassReason(currentState, active, playerSide);
  const items = useGameplaySelector(
    (state) => state.movementIntent.items.length,
  );
  const context = view.composerDockContext;
  const decision =
    context?.active && currentState.phase === GamePhase.Movement
      ? movementDecision(
          items,
          context.budgetOptions ?? [],
          context.choice?.[0],
        )
      : null;
  // An affordable choice keeps one forecast and commit on the board while
  // the player edits the order, checks a warning or adjusts map layers.
  const direct =
    !choosing &&
    !!active &&
    queue.activeSide === playerSide &&
    decision?.nextStep === 'lock-in';
  const loggedShot = shots.volley?.current;
  // Editing on the uncovered map can remove the last outstanding roll.
  const { dismiss } = panels;
  React.useLayoutEffect(() => {
    if (
      (panel === 'checks' && !decision?.rollCount) ||
      (panel === 'log' && !loggedShot)
    )
      dismiss();
  }, [panel, decision?.rollCount, loggedShot, dismiss]);
  const toolsOpen = panel === 'orders' && !surface.turning;
  const staying = decision?.nextStep === 'plot-or-stay';
  const stay = decision ? game.passControl?.stay : undefined;
  // The movement tools own Hold. A wide board shows it while they are closed.
  const holdBeside =
    !compact &&
    !choosing &&
    staying &&
    !toolsOpen &&
    (stay === 'hold' || stay === 'both');
  const passBeside =
    !!game.passControl &&
    passStandsInRow({
      view,
      desktop: !compact,
      choosing,
      shooting: !!shots.shooting,
      passOnly: !!passReason,
      holds: stay === 'hold' || (stay === 'both' && !staying),
    });
  const roster = <BattleRoster game={game} panels={panels} />;
  const hud = (
    <>
      {/* Let the nameplates avoid the notice stack without moving the camera. */}
      <div
        className={styles.serviceNotice}
        data-map-label-inset={finished ? 'group' : true}
      >
        {controls.arrival && (
          <ArrivalPickPrompt
            arrival={controls.arrival}
            marked={!controls.view3d.active}
          />
        )}
        {view.serverBattle?.notice}
        {view.serverBattle?.missingProfile && (
          <p
            role="status"
            className="bg-tactical-surface text-tactical-text flex items-center gap-2 rounded-md p-2 text-sm"
          >
            {view.serverBattle.missingProfile === 'loading' ? (
              <>
                <AppIcon
                  name="loader"
                  size="inline"
                  className="text-accent animate-spin"
                />
                <span>Loading unit data</span>
              </>
            ) : (
              'Unit data unavailable. You can pass this activation.'
            )}
          </p>
        )}
        <div ref={setNews} className={styles.news} />
      </div>
      <BattleControls
        facingHost={panels.setFacing}
        history={history}
        decision={decision}
        commitHost={direct ? setCommit : undefined}
        setFeedback={setFeedback}
        setSystems={setSystems}
        stepsFolded={stepsFolded}
        passOnly={passReason ? attackPassLabel(passReason) : undefined}
        passBeside={passBeside}
        holdHost={holdBeside ? setCommit : undefined}
        passControl={game.passControl}
        view={view}
        choosing={choosing}
        panel={panel}
        show={show}
      />
    </>
  );
  return (
    <BattleSurface.Provider
      value={{
        ...surface,
        dismissDetails: panel === 'details' ? dismiss : undefined,
        ...shots,
        hud,
        desktop: !compact,
        gmTools: view.shellMode === 'gm',
        spectating:
          !!view.serverBattle?.watching && !view.serverBattle.detailsAction,
        serverMode: view.serverBattle?.mode,
        finished: finished
          ? { sideNames: view.serverBattle?.sideNames }
          : undefined,
        commandGate: view.commandGate,
        fullscreen: game.fullscreen,
        directSummaryId: direct ? summaryId : undefined,
        holdFor: holdBeside ? game.passControl?.unitName : undefined,
        feedback: !panel ? feedback : null,
        news,
        systems,
        visibleMoveBudget:
          direct && (!focusedId || focusedId === active)
            ? decision.selected
            : undefined,
      }}
    >
      <div
        className={styles.battle}
        data-battle-root={compact ? 'compact' : 'desktop'}
        data-finished={finished || undefined}
        data-testid={compact ? 'compact-battle' : 'desktop-battle'}
        data-focus-unit={focusedId ?? undefined}
        data-panel={panel ?? undefined}
        data-turning={surface.turning || undefined}
        data-compact-ready={direct || undefined}
        data-pass-beside={passBeside || undefined}
        data-asking={panels.asking || undefined}
        data-fullscreen-available={game.fullscreen.supported || undefined}
        data-shooting={shots.shooting ? true : undefined}
        data-orbit={controls.view3d.active || undefined}
      >
        <MapMenuProvider view={view} show={show}>
          <div className={styles.field}>
            {board}
            <div className={styles.automaticSteps}>
              <AutomaticStepsStrip
                {...view.automaticSteps}
                names={view.eventActorLookup}
                weaponNames={view.eventWeaponLookup}
                onFolded={setStepsFolded}
              />
            </div>
            {choosing && !panel && (
              <div className={styles.choice}>{turnBar}</div>
            )}
          </div>
          {!compact && panel === 'team' && (
            <div
              className={styles.dismissTeam}
              aria-hidden="true"
              onClick={panels.dismiss}
            />
          )}
          <BattlePanelContent
            game={game}
            panels={panels}
            commitOutside={direct || holdBeside}
            moveStep={decision?.nextStep}
            passReason={passReason}
            roster={roster}
          />
        </MapMenuProvider>
        <HotkeyHelpOverlay
          open={controls.helpOpen}
          onClose={controls.handleCloseHelp}
        />
      </div>
    </BattleSurface.Provider>
  );
}
