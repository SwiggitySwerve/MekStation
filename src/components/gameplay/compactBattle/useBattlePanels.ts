import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { GamePhase } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { BattlePanel, IBattleSurface, MapSection } from './BattleSurface';

import { withholdUnmarkedFogTokens } from '../fogVisibility';
import { viewerSideOf } from '../GameplayLayout.types';
import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import { isFocusableAlly } from '../HexMapDisplay/unitFocus';

export type BattlePanelHost = (node: HTMLDivElement | null) => void;
type MovementTool = 'ledger' | 'posture' | 'actions' | 'legend';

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
  readonly movementTool: MovementTool | 'more' | null;
  readonly toggleOrders: (tool?: MovementTool) => void;
  readonly setMenu: BattlePanelHost;
  readonly setFacing: BattlePanelHost;
  readonly setCommit: BattlePanelHost;
  readonly setPosture: BattlePanelHost;
  readonly setActions: BattlePanelHost;
  readonly setLegend: BattlePanelHost;
  readonly setLedger: BattlePanelHost;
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
  const [turning, setTurning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [movementTool, setMovementTool] =
    useState<IBattlePanels['movementTool']>(null);
  const [panel, setPanel] = useState<BattlePanel | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const scrollBody = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<HTMLDivElement | null>(null);
  const [mapSection, setMapSection] = useState<MapSection>('View');
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const [facing, setFacing] = useState<HTMLDivElement | null>(null);
  const [commit, setCommit] = useState<HTMLDivElement | null>(null);
  const [posture, setPosture] = useState<HTMLDivElement | null>(null);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [legend, setLegend] = useState<HTMLDivElement | null>(null);
  const [marks, setMarks] = useState<HTMLDivElement | null>(null);
  const [ledger, setLedger] = useState<HTMLDivElement | null>(null);
  const [checks, setChecks] = useState<HTMLDivElement | null>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setTurning(false);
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
  // with the mode.
  const gmTools = view.shellMode === 'gm';
  const hadGmTools = useRef(false);
  useLayoutEffect(() => {
    if (gmTools === hadGmTools.current) return;
    hadGmTools.current = gmTools;
    opener.current = null;
    setTurning(false);
    setInspectedUnit(null);
    setPanel(gmTools ? 'orders' : null);
  }, [gmTools]);
  const wasPaused = useRef(paused);
  useLayoutEffect(() => {
    if (paused) {
      if (panel || turning) close(false);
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
  }, [paused, view, controls, panel, turning, close]);

  // History owns focus until its native dialog closes.
  const historyOpen = view.layout?.eventLogCollapsed === false;
  useLayoutEffect(() => {
    if (historyOpen && panel) close(false);
  }, [historyOpen, panel, close]);
  const dismiss = useCallback(() => close(true), [close]);
  const show: IBattlePanels['show'] = (key, button, section = 'View') => {
    if (turning) {
      setTurning(false);
      if (key === 'orders') {
        close(false);
        return;
      }
    }
    if (panel === key && (key !== 'map' || mapSection === section)) {
      dismiss();
      return;
    }
    // The Match/Campaign button is hidden as soon as details open.
    if (key !== 'details' || panel !== 'menu') opener.current = button;
    if (key === 'map') setMapSection(section);
    if (key === 'orders') setMovementTool(null);
    setInspectedUnit(
      key === 'unit' ? (focusedId ?? active ?? selectedUnitId) : null,
    );
    setPanel(key);
  };
  const inspect = (id: string) => {
    if (!session.currentState.units[id]) return;
    if (panel !== 'unit' && panel !== 'team' && panel !== 'roster')
      opener.current = null;
    setTurning(false);
    setInspectedUnit(id);
    setPanel('unit');
  };
  const openHelp = () => {
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
    setPanel(null);
    controls.handleToggleHelp();
  };
  const identity = [session.id, turn, phase, active].join('/');
  const previous = useRef(identity);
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
  const movementActor = view.composerDockContext?.active
    ? (view.composerDockContext.unit?.id ?? null)
    : null;
  // Movement selection belongs to GameSessionPage. Choose the local shooter
  // or melee actor once per activation so the compact roster can inspect freely.
  const prepared = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (choosing) {
      setTurning(false);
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
    if (identity === previous.current) return;
    previous.current = identity;
    setTurning(false);
    setFocus(null);
    // A unit sheet opened for the previous activation is stale. Focus returns
    // to the opener only while it is still inside the closing panel.
    if (
      (panel !== 'orders' || gmTools) &&
      panel !== 'menu' &&
      panel !== 'unit' &&
      panel !== 'checks'
    )
      return;
    const owner = (scrollBody.current ?? closeButton.current)?.closest(
      '[data-battle-panel]',
    );
    const held = document.activeElement;
    close(!held || held === document.body || owner?.contains(held) === true);
  }, [identity, panel, close, gmTools]);
  const group = panel === 'map' ? mapSection : null;
  useLayoutEffect(() => {
    if (!panel || panel === 'log' || paused) return;
    const body = scrollBody.current;
    if (body) body.scrollTop = 0;
    // The roster and draft stay mounted behind other lists.
    const listButton = (selector = '') =>
      body?.querySelector<HTMLButtonElement>(
        `button:enabled${selector}:not([hidden] *)`,
      );
    const focus =
      closeButton.current ??
      listButton('[data-unit-id][tabindex="0"]') ??
      listButton('[aria-current="true"]') ??
      listButton();
    focus?.focus({ preventScroll: true });
    if (!closeButton.current) focus?.scrollIntoView?.({ block: 'nearest' });
  }, [panel, group, paused]);
  useEffect(() => {
    if ((!panel && !turning) || controls.helpOpen) return;
    const close = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        isAnyDialogOpen()
      )
        return;
      event.preventDefault();
      if (turning) {
        setTurning(false);
        facing
          ?.querySelector<HTMLButtonElement>(
            '[data-testid="facing-picker-trigger"]',
          )
          ?.focus({ preventScroll: true });
      } else dismiss();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [dismiss, panel, controls.helpOpen, turning, facing]);

  return {
    surface: {
      historyOpen,
      panel,
      map,
      mapSection,
      menu,
      facing,
      turning,
      toggleTurning: () => {
        if (panel && panel !== 'orders') close(false);
        // Orders come back at the speeds, not at the group left open.
        setMovementTool(null);
        setTurning(!turning);
      },
      commit,
      posture,
      actions,
      legend,
      marks,
      setMarks,
      ledger,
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
    movementTool,
    toggleOrders: (tool) => {
      if (scrollBody.current) scrollBody.current.scrollTop = 0;
      setMovementTool((current) =>
        tool ? (current === tool ? 'more' : tool) : current ? null : 'more',
      );
    },
    setMenu,
    setFacing,
    setCommit,
    setPosture,
    setActions,
    setLegend,
    setLedger,
    setChecks,
  };
}
