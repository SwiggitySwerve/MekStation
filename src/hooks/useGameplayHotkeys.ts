/**
 * useGameplayHotkeys - attaches document-level keydown handlers for
 * camera pan/zoom, overlay toggles, unit focus recenter, and the
 * hotkey help overlay.
 *
 * Why a dedicated hook rather than scattered listeners:
 *   - Spec section 3 defines a single consolidated hotkey contract; having
 *     one effect that owns the listener makes precedence explicit
 *     (Esc first, then modal-guarded keys, then camera keys).
 *   - Esc and the help key stay live while a modal suppresses the other
 *     keys, so the shortcuts help can be closed; no other modal is
 *     dismissed from here.
 */

import { useEffect } from 'react';

import {
  hasCommandModifier,
  isInteractiveControl,
  isShortcutOwnedElsewhere,
} from '@/components/gameplay/help/tacticalShortcuts';

import type { CameraControls } from './useCameraControls';

type PanDirection = Parameters<CameraControls['panByHex']>[0];

export interface UseGameplayHotkeysArgs {
  /** Camera action surface (from `useCameraControls`). */
  readonly camera: CameraControls;
  /** Currently-selected unit's hex; Space recenters on this. */
  readonly selectedUnitHex: { q: number; r: number } | null;
  /** Toggle minimap visibility (M hotkey). */
  readonly onToggleMinimap: () => void;
  /** Toggle firing-arc overlay (Shift+A hotkey; plain A pans left). */
  readonly onToggleArcs: () => void;
  /** Toggle LOS overlay (L hotkey). */
  readonly onToggleLOS: () => void;
  /** Open/close the hotkey help overlay (? hotkey). */
  readonly onToggleHelp: () => void;
  /** Close all modal overlays, clear hover state (Esc hotkey). */
  readonly onEscape: () => void;
  /**
   * Whether a modal overlay is currently open. When true, most
   * hotkeys are suppressed (so typing in a dialog input doesn't
   * stutter the camera), but Esc and `?` still dispatch.
   */
  readonly modalOpen: boolean;
  /**
   * Whether the hook is enabled at all. Tests pass `false` to
   * disable the global listener in environments without a real
   * document.
   */
  readonly enabled?: boolean;
  /**
   * False while another board (the opt-in 3D view) replaces the SVG board:
   * camera pan/zoom, Space recentre and the overlay/minimap toggles all act
   * on the hidden board, so they are ignored. Esc and `?` still dispatch.
   */
  readonly boardHotkeysEnabled?: boolean;
  readonly orbit?: Pick<CameraControls, 'zoomIn' | 'zoomOut'>;
}

type GameplayHotkeyContext = Omit<
  UseGameplayHotkeysArgs,
  'enabled' | 'modalOpen' | 'boardHotkeysEnabled'
>;

type GameplayHotkeyHandler = (
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
) => boolean;

export const PAN_DIRECTION_BY_KEY: Readonly<Record<string, PanDirection>> = {
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  a: 'left',
  // Caps Lock reports 'A' without Shift; only Shift+A toggles arcs.
  A: 'left',
  ArrowLeft: 'left',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
};

export const ZOOM_BY_KEY: Readonly<Record<string, 'in' | 'out'>> = {
  '+': 'in',
  '=': 'in',
  '-': 'out',
  _: 'out',
};

export const TOGGLE_BY_KEY: Readonly<
  Record<string, (context: GameplayHotkeyContext) => void>
> = {
  m: (context) => context.onToggleMinimap(),
  M: (context) => context.onToggleMinimap(),
  l: (context) => context.onToggleLOS(),
  L: (context) => context.onToggleLOS(),
};

const GAMEPLAY_HOTKEY_HANDLERS: readonly GameplayHotkeyHandler[] = [
  handleArcToggleHotkey,
  handlePanHotkey,
  handleZoomHotkey,
  handleRecenterHotkey,
  handleToggleHotkey,
];

function preventDefaultAndRun(event: KeyboardEvent, action: () => void): void {
  event.preventDefault();
  action();
}

function isHelpKey(event: KeyboardEvent): boolean {
  return event.key === '?' || (event.shiftKey && event.key === '/');
}

function handleAlwaysAvailableHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): boolean {
  if (event.key === 'Escape') {
    context.onEscape();
    return true;
  }

  if (isHelpKey(event)) {
    preventDefaultAndRun(event, context.onToggleHelp);
    return true;
  }

  return false;
}

function handleArcToggleHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): boolean {
  if (!event.shiftKey || event.key.toLowerCase() !== 'a') return false;
  if (!event.repeat) preventDefaultAndRun(event, context.onToggleArcs);
  return true;
}

function handlePanHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): boolean {
  const direction = PAN_DIRECTION_BY_KEY[event.key];
  if (!direction) return false;

  preventDefaultAndRun(event, () => context.camera.panByHex(direction));
  return true;
}

function handleZoomHotkey(
  event: KeyboardEvent,
  context: { readonly camera: Pick<CameraControls, 'zoomIn' | 'zoomOut'> },
): boolean {
  const zoom = ZOOM_BY_KEY[event.key];
  if (!zoom) return false;

  preventDefaultAndRun(event, () => {
    if (zoom === 'in') {
      context.camera.zoomIn();
    } else {
      context.camera.zoomOut();
    }
  });
  return true;
}

function handleRecenterHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): boolean {
  if (event.key !== ' ') return false;
  // A focused button, link or menu item answers Space natively.
  if (isInteractiveControl(event.target)) return true;
  const selectedUnitHex = context.selectedUnitHex;
  if (selectedUnitHex) {
    preventDefaultAndRun(event, () => context.camera.centerOn(selectedUnitHex));
  }
  return true;
}

function handleToggleHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): boolean {
  const toggle = TOGGLE_BY_KEY[event.key];
  if (!toggle) return false;

  // A held key auto-repeats; an overlay flips once per press.
  if (!event.repeat) preventDefaultAndRun(event, () => toggle(context));
  return true;
}

function handleGameplayHotkey(
  event: KeyboardEvent,
  context: GameplayHotkeyContext,
): void {
  for (const handleHotkey of GAMEPLAY_HOTKEY_HANDLERS) {
    if (handleHotkey(event, context)) return;
  }
}

export function useGameplayHotkeys(args: UseGameplayHotkeysArgs): void {
  const {
    camera,
    selectedUnitHex,
    onToggleMinimap,
    onToggleArcs,
    onToggleLOS,
    onToggleHelp,
    onEscape,
    modalOpen,
    enabled = true,
    boardHotkeysEnabled = true,
    orbit,
  } = args;

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    const handler = (event: KeyboardEvent): void => {
      if (isShortcutOwnedElsewhere(event)) return;

      const context: GameplayHotkeyContext = {
        camera,
        selectedUnitHex,
        onToggleMinimap,
        onToggleArcs,
        onToggleLOS,
        onToggleHelp,
        onEscape,
      };

      if (handleAlwaysAvailableHotkey(event, context)) return;
      if (modalOpen || hasCommandModifier(event)) return;
      if (!boardHotkeysEnabled) {
        if (orbit) handleZoomHotkey(event, { camera: orbit });
        return;
      }

      handleGameplayHotkey(event, context);
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    enabled,
    camera,
    selectedUnitHex,
    onToggleMinimap,
    onToggleArcs,
    onToggleLOS,
    onToggleHelp,
    onEscape,
    modalOpen,
    boardHotkeysEnabled,
    orbit,
  ]);
}
