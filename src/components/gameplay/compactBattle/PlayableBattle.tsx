/**
 * One live board stays mounted as the space for controls changes. Only the
 * HUD and the floating controls adapt to the available width and height.
 */
import React, { useEffect, useId, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { TacticalTurnRailProps } from '../TacticalTurnRail';
import type { IBattleFullscreen } from './useBattleFullscreen';

import { AutomaticStepsStrip } from '../automaticSteps/AutomaticStepsStrip';
import { GameplayTopBand } from '../GameplayLayout.topBand';
import { HotkeyHelpOverlay } from '../help/HotkeyHelpOverlay';
import {
  draftRefusalText,
  movementDecision,
} from '../MovementIntentComposer/movementDecision';
import { deriveLabelNames } from '../tabletop/labelNames';
import { labelledTokens } from '../tabletop/TabletopLabels';
import { pendingUnitIds } from '../TacticalTurnRail/TacticalTurnRail.status';
import {
  advanceIcon,
  attackPassLabel,
  attackPassReason,
} from '../turnSequence/turnPresentation';
import { BattleControlHint } from './BattleControlHint';
import { BattleControls } from './BattleControls';
import { BattlePanelContent } from './BattlePanelContent';
import { SpectatorControls } from './BattlePlayback';
import { battleStyles as styles } from './battleStyles';
import { BattleSurface, useBattleSurface } from './BattleSurface';
import { BattleMessageProvider, BattleRefusals } from './BattleWindow';
import { MapMenuProvider } from './MapMenu';
import { useBattlePanels, type IBattlePanels } from './useBattlePanels';
import { useBattleShots } from './useBattleShots';
import { useMovementSheetDock } from './useMovementSheetDock';

export interface IPlayableBattleProps {
  readonly fullscreen: IBattleFullscreen;
  readonly view: IGameplayLayoutViewProps;
  readonly board: React.ReactNode;
  readonly dock: React.ReactNode;
  readonly inspectSheet: (id: string | null) => React.ReactNode;
  readonly turnBar: React.ReactNode;
  readonly choosing: boolean;
  readonly showsFlightOrders?: boolean;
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
  const shooting = useBattleSurface()?.shooting;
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
    ) {
      if (shooting?.facingStep?.pending) inspect(id);
      else view.onUnitSelect(id);
    } else inspect(id);
  };
  return (
    <GameplayTopBand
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
    />
  );
}

export function PlayableBattle(game: IPlayableBattleProps): React.ReactElement {
  const { view, board, turnBar, choosing } = game;
  const playback = React.useContext(SpectatorControls);
  const root = React.useRef<HTMLDivElement>(null);
  // A programmatic focus transfer inherits the last keyboard focus ring
  // in Chromium, even when the player just tapped an already focused opener.
  React.useEffect(() => {
    const keyboard = () => root.current?.removeAttribute('data-pointer');
    document.addEventListener('keydown', keyboard, true);
    return () => document.removeEventListener('keydown', keyboard, true);
  }, []);
  const {
    compact,
    controls,
    session,
    phaseQueueProjection: queue,
    playerSide,
  } = view;
  useBattleViewport(!controls.battleLayout?.showNavigation);
  const pending = pendingUnitIds(
    queue,
    view.isHiddenFromViewer,
    session.currentState.units,
  );
  const panels = useBattlePanels(view, choosing);
  const shots = useBattleShots(view, panels.surface.phone);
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
  const [systems, setSystems] = useState<HTMLDivElement | null>(null);
  const [stepsFolded, setStepsFolded] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [airOrderOpen, setAirOrderOpen] = useState(false);
  const [strafeTargets, markStrafeTargets] = useState<ReadonlySet<string>>();
  const { surface, show } = panels;
  const { panel, activeId: active, focusedId } = surface;
  const { currentState } = session;
  const finished = currentState.status === GameStatus.Completed;
  const needsMapNames = airOrderOpen || panel === 'log' || panel === 'menu';
  const visible = React.useMemo(
    () => labelledTokens(view.tokens, session.config.fogOfWar),
    [view.tokens, session.config.fogOfWar],
  );
  const mapSides = React.useMemo(
    () => new Map(visible.map(({ unitId, side }) => [unitId, side])),
    [visible],
  );
  const mapLabels = React.useMemo(
    () => (needsMapNames ? deriveLabelNames(visible) : undefined),
    [needsMapNames, visible],
  );
  const passReason = attackPassReason(currentState, active, playerSide);
  const items = useGameplaySelector(
    (state) => state.movementIntent.items.length,
  );
  const context = view.composerDockContext;
  const refusal = useGameplaySelector((state) =>
    draftRefusalText(state.movementIntent, context?.unit),
  );
  const decision =
    context?.active && currentState.phase === GamePhase.Movement
      ? movementDecision(
          items,
          context.budgetOptions ?? [],
          context.choice?.[0],
          refusal,
        )
      : null;
  const movementPanel =
    decision && (panel === 'unit' || (surface.phone && panel === 'team'))
      ? panel
      : null;
  const sheetActor = movementPanel ? surface.movementActor : null;
  useMovementSheetDock(root, movementPanel, sheetActor, panels.selected, items);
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
  const roster = <BattleRoster game={game} panels={panels} />;
  const hud = (
    <>
      <BattleControls
        view={view}
        panels={panels}
        dock={game.dock}
        choosing={choosing}
        decision={decision}
        direct={direct}
        passReason={passReason ?? undefined}
        passOnly={passReason ? attackPassLabel(passReason) : undefined}
        passControl={game.passControl}
        roster={roster}
        setSystems={setSystems}
        stepsFolded={stepsFolded}
      />
    </>
  );
  return (
    <BattleMessageProvider>
      <BattleSurface.Provider
        value={{
          ...surface,
          mapLabels,
          mapSides,
          pending,
          dismissPanel: dismiss,
          setCorrecting,
          airOrderOpen,
          setAirOrderOpen,
          strafeTargets,
          markStrafeTargets,
          dismissDetails: panel === 'details' ? dismiss : undefined,
          ...shots,
          hud,
          desktop: !compact,
          gmTools: view.shellMode === 'gm',
          gmAdvanceIcon:
            view.shellMode === 'gm'
              ? advanceIcon(session.currentState)
              : undefined,
          spectating:
            view.shellMode === 'spectator' && !view.serverBattle?.detailsAction,
          serverMode: view.serverBattle?.mode,
          commandedBy: view.commandedBy,
          finished,
          sideNames: view.serverBattle?.sideNames,
          commandGate: view.commandGate,
          fullscreen: game.fullscreen,
          directSummaryId: direct ? summaryId : undefined,
          holdFor: decision ? game.passControl?.unitName : undefined,

          systems,
          visibleMoveBudget:
            direct && (!focusedId || focusedId === active)
              ? decision.selected
              : undefined,
        }}
      >
        <div
          ref={root}
          onPointerDownCapture={(event) => {
            event.currentTarget.dataset.pointer = '';
          }}
          className={styles.battle}
          data-long-turn-list={pending.length > 2 || undefined}
          data-with-playback={!!playback || undefined}
          data-battle-root={compact ? 'compact' : 'desktop'}
          data-phone-battle={surface.phone || undefined}
          data-reading-history={surface.historyOpen === 'corner' || undefined}
          data-finished={finished || undefined}
          data-testid={compact ? 'compact-battle' : 'desktop-battle'}
          data-focus-unit={focusedId ?? undefined}
          data-map-focus-inset={
            (!finished &&
              (surface.phone || !sheetActor) &&
              panel === 'unit' &&
              focusedId &&
              focusedId === panels.selected) ||
            undefined
          }
          data-panel={panel ?? undefined}
          data-turning={surface.turning || undefined}
          data-asking={panels.asking || undefined}
          data-air-order-open={airOrderOpen || undefined}
          data-correcting={(panel === 'details' && correcting) || undefined}
          data-fullscreen-available={game.fullscreen.supported || undefined}
          data-shooting={shots.shooting ? true : undefined}
          data-has-shots={!!loggedShot || undefined}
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
            <BattlePanelContent
              game={game}
              panels={panels}
              moving={!!decision}
              passReason={passReason}
            />
          </MapMenuProvider>
          {playback}
          {/* Stays in the page: adding an element anywhere but last in the
              battle frame restyles the whole map. */}
          {!compact && (
            <div
              className={styles.dismissTeam}
              data-testid="team-dismiss"
              aria-hidden="true"
              hidden={panel !== 'team'}
              onClick={panels.dismiss}
            />
          )}
          <BattleControlHint />
          {/* After the map and all that stays, for the same reason. */}
          {surface.melee && !finished && (
            <span
              className={styles.panel}
              data-melee-frame=""
              aria-hidden="true"
            />
          )}
          <BattleRefusals root={root} />
          <HotkeyHelpOverlay
            open={controls.helpOpen}
            onClose={controls.handleCloseHelp}
          />
        </div>
      </BattleSurface.Provider>
    </BattleMessageProvider>
  );
}
