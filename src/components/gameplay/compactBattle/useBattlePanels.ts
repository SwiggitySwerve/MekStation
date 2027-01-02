import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { BattlePanel, IBattleSurface, MapSection } from './BattleSurface';

import { withholdUnmarkedFogTokens } from '../fogVisibility';
import { isComputerBattle, viewerSideOf } from '../GameplayLayout.types';
import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import { isFocusableAlly } from '../HexMapDisplay/unitFocus';

export type BattlePanelHost = (node: HTMLDivElement | null) => void;

export interface IBattlePanels {
  readonly surface: Omit<IBattleSurface, 'hud'>;
  readonly selected: string | null;
  /** A question about an order stands beside the unit. */
  readonly asking: boolean;
  readonly allies: ReadonlySet<string>;
  readonly dismiss: () => void;
  readonly show: (
    key: BattlePanel,
    opener: HTMLButtonElement,
    section?: MapSection,
  ) => void;
  readonly openHelp: () => void;
  readonly closeButton: React.RefObject<HTMLButtonElement | null>;
  readonly scrollBody: React.RefObject<HTMLDivElement | null>;
  readonly setMap: BattlePanelHost;
  readonly setTools: BattlePanelHost;
  readonly setEquipment: BattlePanelHost;
  readonly setShortcut: BattlePanelHost;
  readonly setShotDetails: BattlePanelHost;
  readonly setMenu: BattlePanelHost;
  readonly setFacing: BattlePanelHost;
  readonly setCommit: BattlePanelHost;
  readonly setPosture: BattlePanelHost;
  readonly setChecks: BattlePanelHost;
}

export interface IBattlePanelControls {
  readonly view: IGameplayLayoutViewProps;
  readonly panel: BattlePanel | null;
  readonly show: IBattlePanels['show'];
}

interface IPanelTrigger {
  readonly 'aria-expanded': boolean;
  readonly 'aria-controls': string;
  readonly onClick: React.MouseEventHandler<HTMLButtonElement>;
}

export function battlePanelTrigger(
  panel: BattlePanel | null,
  show: IBattlePanels['show'],
): (key: BattlePanel) => IPanelTrigger {
  return (key: BattlePanel) => ({
    'aria-expanded': panel === key,
    'aria-controls': 'compact-battle-panel',
    onClick: (event: React.MouseEvent<HTMLButtonElement>) =>
      show(key, event.currentTarget),
  });
}

/** Each activation owns its panels across viewport and orientation changes. */
export function useBattlePanels(
  view: IGameplayLayoutViewProps,
  choosing: boolean,
): IBattlePanels {
  // Inspection belongs to this surface and never changes the command actor.
  const [inspectedUnit, setInspectedUnit] = useState<string | null>(null);
  const {
    session,
    controls,
    phaseQueueProjection: queue,
    playerSide,
    selectedUnitId,
  } = view;
  const viewerSide = viewerSideOf(view);
  const { turn, phase } = session.currentState;
  const active = queue.activeUnitId;
  // The directional pad is open until the player folds it.
  const [padFolded, setPadFolded] = useState(false);
  const [correctionHex, markCorrectionHex] =
    useState<IBattleSurface['correctionHex']>(null);
  const correctHex =
    useRef<NonNullable<IBattleSurface['correctHex']>['current']>(null);
  const [asking, setAsking] = useState(false);
  /** The panel the player opened. */
  const [panel, setPanel] = useState<BattlePanel | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const scrollBody = useRef<HTMLDivElement | null>(null);
  // The one answer for the whole battle, whoever plays and at whatever stage.
  // Everything else reads it from the surface.
  const phone = !!view.phoneLayout;
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const [equipment, setEquipment] = useState<HTMLDivElement | null>(null);
  const [shortcut, setShortcut] = useState<HTMLDivElement | null>(null);
  const [shotDetails, setShotDetails] = useState<HTMLDivElement | null>(null);
  const [map, setMap] = useState<HTMLDivElement | null>(null);
  const [mapSection, setMapSection] = useState<MapSection>('View');
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const [facing, setFacing] = useState<HTMLDivElement | null>(null);
  const [commit, setCommit] = useState<HTMLDivElement | null>(null);
  const [posture, setPosture] = useState<HTMLDivElement | null>(null);
  const [checks, setChecks] = useState<HTMLDivElement | null>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setPanel(null);
    setInspectedUnit(null);
    const trigger = opener.current;
    opener.current = null;
    if (!restoreFocus) return;
    const held = document.activeElement;
    requestAnimationFrame(() => {
      // By then the player may have opened another panel, or moved on.
      const now = document.activeElement;
      if (opener.current || (now !== held && now !== document.body)) return;
      if (trigger?.isConnected && !trigger.disabled)
        trigger.focus({ preventScroll: true });
      else
        document
          .querySelector<HTMLButtonElement>(
            '[data-testid="compact-unit"], [data-testid="compact-orders"], [data-testid="sp-advance-phase-button"], [data-testid="compact-status"], [data-testid="compact-menu"]',
          )
          ?.focus({ preventScroll: true });
    });
  }, []);
  // A pause takes precedence over any open sheet or native history dialog.
  // Keep the map and draft mounted. Restore the menu on resume only if the
  // player has not moved focus elsewhere.
  const paused = !!view.serverBattle?.paused;
  // The tools are what the game master came for: they open at once, and close
  // with the mode. On a phone they would cover the map, so there they wait
  // behind their button.
  const gmTools = view.shellMode === 'gm';
  const movementActor = view.composerDockContext?.active
    ? (view.composerDockContext.unit?.id ?? null)
    : null;
  // On a wide board the speeds and postures stay beside the pad even while
  // another panel is open.
  const standing =
    !view.compact &&
    !gmTools &&
    !choosing &&
    movementActor !== null &&
    phase === GamePhase.Movement;
  const hadGmTools = useRef(false);
  useLayoutEffect(() => {
    if (gmTools === hadGmTools.current) return;
    hadGmTools.current = gmTools;
    opener.current = null;
    setInspectedUnit(null);
    setPanel(gmTools && !phone ? 'orders' : null);
  }, [gmTools, phone]);
  const wasPaused = useRef(paused);
  useLayoutEffect(() => {
    if (paused) {
      if (panel) close(false);
      if (view.layout?.eventLogCollapsed === false)
        view.onEventLogCollapsedChange(true);
      if (controls.helpOpen) controls.handleCloseHelp();
    } else if (wasPaused.current && document.activeElement === document.body) {
      scrollBody.current
        ?.closest('[data-battle-root]')
        ?.querySelector<HTMLButtonElement>('[data-testid="compact-menu"]')
        ?.focus({ preventScroll: true });
    }
    wasPaused.current = paused;
  }, [paused, view, controls, panel, close]);

  // History owns focus until its native dialog closes.
  const historyOpen = view.layout?.eventLogCollapsed === false;
  useLayoutEffect(() => {
    if (historyOpen && panel) close(false);
  }, [historyOpen, panel, close]);
  const dismiss = useCallback(() => close(true), [close]);
  const show: IBattlePanels['show'] = (key, button, section = 'View') => {
    // They are in view already.
    if (key === 'orders' && standing) return;
    if (panel === key && (key !== 'map' || mapSection === section)) {
      dismiss();
      return;
    }
    // The Match/Campaign button is hidden as soon as details open.
    if (
      panel !== 'menu' ||
      (key !== 'details' && key !== 'goal' && key !== 'messages' && !phone)
    )
      opener.current = button;
    if (key === 'map') setMapSection(section);
    setInspectedUnit(
      key === 'unit' ? (focusedId ?? active ?? selectedUnitId) : null,
    );
    setPanel(key);
  };
  const inspect = (id: string) => {
    if (!session.currentState.units[id]) return;
    if (panel !== 'unit' && panel !== 'team' && panel !== 'roster')
      opener.current = null;
    setInspectedUnit(id);
    setPanel('unit');
  };
  const openHelp = () => {
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
    setPanel(null);
    controls.handleToggleHelp();
  };
  // Only a player’s orders belong to an activation. An observer can
  // keep reading a sheet and following one unit while the AI plays.
  const identity = isComputerBattle(view)
    ? session.id
    : [session.id, turn, phase, active].join('/');
  const finished = session.currentState.status === GameStatus.Completed;
  const previous = useRef({ identity, finished });
  const [focus, setFocus] = useState<{ id: string; turn: string } | null>(null);
  const allies = useMemo(
    () =>
      new Set(
        withholdUnmarkedFogTokens(view.tokens, session.config.fogOfWar === true)
          .filter((token) => isFocusableAlly(token, viewerSide))
          .map((token) => token.unitId),
      ),
    [view.tokens, session.config.fogOfWar, viewerSide],
  );
  const canFocus = useCallback(
    (id: string) => !controls.view3d.active && allies.has(id),
    [controls.view3d.active, allies],
  );
  const focusedId =
    focus?.turn === identity && canFocus(focus.id) ? focus.id : null;
  const focusUnit = (id: string) => {
    if (!canFocus(id)) return;
    setFocus(focusedId === id ? null : { id, turn: identity });
    if (panel === 'roster' || panel === 'team') dismiss();
  };
  // Folding the arrows keeps the centre and its camera clearance in place.
  // Only a phone panel or question takes that space.
  const padInPlace =
    movementActor !== null &&
    !(phone && (panel !== null || !!view.serverBattle?.answering));
  const turning = padInPlace && !padFolded;
  // Movement selection belongs to GameSessionPage. Choose the local shooter
  // or melee actor once per activation so the compact roster can inspect freely.
  const prepared = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (choosing) {
      setPanel(null);
      setInspectedUnit(null);
      opener.current = null;
    }
  }, [choosing]);
  useEffect(() => {
    if (
      prepared.current === identity ||
      !active ||
      queue.activeSide !== playerSide ||
      view.commandGate?.available === false ||
      !view.isPlayerTurn ||
      (phase !== GamePhase.WeaponAttack && phase !== GamePhase.PhysicalAttack)
    )
      return;
    prepared.current = identity;
    if (view.selectedUnitId !== active) view.onUnitSelect(active);
  }, [active, identity, phase, queue.activeSide, playerSide, view]);
  useLayoutEffect(() => {
    // A concession can end the match without changing the actor or phase.
    // Close live details once on that transition. Final details can reopen.
    const ended = finished && !previous.current.finished;
    const changed = identity !== previous.current.identity;
    previous.current = { identity, finished };
    if (changed) setFocus(null);
    const stale =
      changed &&
      ((panel === 'orders' && !gmTools) ||
        panel === 'menu' ||
        panel === 'equipment' ||
        panel === 'volley' ||
        panel === 'unit' ||
        panel === 'checks');
    if (!stale && !(ended && panel === 'details')) return;
    // Return focus only if it still belongs to the closing panel.
    const owner = (scrollBody.current ?? closeButton.current)?.closest(
      '[data-battle-panel]',
    );
    const held = document.activeElement;
    close(!held || held === document.body || owner?.contains(held) === true);
  }, [identity, finished, panel, close, gmTools]);
  useLayoutEffect(() => {
    if (!phone && panel === 'equipment') close(true);
    // A resize can replace the tool that opened the map. Leave focus on
    // the selected layer until dismissal, then return to this board's trigger.
    if (panel === 'map' && !opener.current?.isConnected) {
      opener.current =
        scrollBody.current
          ?.closest('[data-battle-root]')
          ?.querySelector<HTMLButtonElement>('[data-map-panel-trigger]') ??
        null;
    }
  }, [phone, panel, close]);
  const group = panel === 'map' ? mapSection : null;
  useLayoutEffect(() => {
    if (!panel || panel === 'log' || paused) return;
    const body = scrollBody.current;
    if (body) body.scrollTop = 0;
    // A launch notice shares the scroll body and takes its buttons with it
    // when it expires. Turn Order owns focus for as long as it is open.
    const list =
      panel === 'roster' ? body?.querySelector('[data-floating-roster]') : body;
    // The roster and draft stay mounted behind other lists.
    const listButton = (selector = '') =>
      list?.querySelector<HTMLButtonElement>(
        `button:enabled${selector}:not([hidden] *)`,
      );
    const focus =
      closeButton.current ??
      listButton('[data-unit-id][tabindex="0"]') ??
      listButton('[aria-current="true"]') ??
      listButton();
    // Opening Turn Order should show the instruction first. If its first
    // action is below the fold, start keyboard navigation on the list.
    if (
      panel === 'roster' &&
      body &&
      focus &&
      focus.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom
    ) {
      body.focus({ preventScroll: true });
      return;
    }
    if (
      !focus &&
      (panel === 'roster' || panel === 'goal' || panel === 'messages')
    )
      body?.focus({ preventScroll: true });
    focus?.focus({ preventScroll: true });
    if (!closeButton.current && panel !== 'roster')
      focus?.scrollIntoView?.({ block: 'nearest' });
  }, [panel, group, paused]);
  useEffect(() => {
    if (!panel || controls.helpOpen) return;
    const close = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        isAnyDialogOpen()
      )
        return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [dismiss, panel, controls.helpOpen]);

  return {
    surface: {
      historyOpen: historyOpen ? (phone ? 'corner' : 'drawer') : undefined,
      melee:
        phase === GamePhase.PhysicalAttack &&
        !!view.planningPanel &&
        view.shellMode !== 'gm',
      correctHex,
      correctionHex,
      markCorrectionHex,
      phone,
      tools,
      equipment,
      shortcut,
      shotDetails,
      showPanel: show,
      panelOpener: opener,
      panel,
      standing,
      map,
      mapSection,
      menu,
      facing,
      padInPlace,
      turning,
      toggleTurning: () => {
        // On a phone the pad and an open panel take turns.
        if (phone && panel) close(false);
        setPadFolded(turning);
      },
      commit,
      posture,
      checks,
      setAsking,
      inspect,
      activeId: active,
      focusUnit,
      focusedId,
      canFocus,
      movementActor,
    },
    asking,
    selected: inspectedUnit ?? active ?? selectedUnitId,
    allies,
    dismiss,
    show,
    openHelp,
    closeButton,
    scrollBody,
    setMap,
    setTools,
    setEquipment,
    setShortcut,
    setShotDetails,
    setMenu,
    setFacing,
    setCommit,
    setPosture,
    setChecks,
  };
}
