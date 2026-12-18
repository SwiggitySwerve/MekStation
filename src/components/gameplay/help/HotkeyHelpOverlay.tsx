/**
 * HotkeyHelpOverlay — modal that lists every in-app keyboard
 * shortcut, grouped by category (Camera, Movement, Overlays, Combat, Help).
 *
 * Why a modal rather than a tooltip:
 *   - Spec § 6 requires the overlay to open on `?`, close on Esc, and
 *     list every hotkey in one place.
 *   - A full-screen (or near-full) modal also gives us a predictable
 *     focus trap point — pressing Esc only dismisses the overlay,
 *     not some other unrelated piece of hover UI.
 *
 * Modal contract: focus moves to Close on open, Tab stays inside, focus
 * that escapes is pulled back, Esc closes, and focus returns to a still
 * mounted opener. Every key except `?` stops at the dialog, so no commit,
 * posture, waypoint or board command behind it can act while it is open.
 *
 * First-time prompt:
 *   - Per spec § 6.4 and the "First-time prompt" scenario, we track
 *     a boolean in localStorage under `mekstation.camera.hotkeyHintSeen`.
 *     Once the user opens the overlay (or dismisses the hint), the
 *     flag is set and the hint never re-renders in any future
 *     session.
 *
 * Touch: on a coarse primary pointer the dialog opens with a Touch group
 * above the keyboard groups, worded for the layout that hosts it (compact
 * battle, desktop battle or the standard board, read from BattleSurface), and
 * the keyboard-only `?` hint badge does not render (nor mark itself seen).
 *
 * Battle: every PlayableBattle uses the round battle controls at any width,
 * so the dialog also carries a short Battle Screen guide to them
 * (battleScreenGuide), only while Help is open. A fine pointer gets a note
 * that clicks stand in for taps and the wheel zooms.
 *
 * @spec openspec/changes/add-minimap-and-camera-controls/specs/camera-controls/spec.md
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { trapFocus } from '@/components/customizer/dialogs/ModalOverlay';
import { AppIcon } from '@/components/ui/AppIcon';

import { ShotSymbolKey } from '../AttackIntentComposer/ShotSymbols';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import {
  BATTLE_SCREEN_GUIDE,
  BATTLE_SCREEN_GUIDE_TITLE,
  BATTLE_SCREEN_POINTER_GUIDE,
} from './battleScreenGuide';
import {
  ARC_TOGGLE_LABEL,
  HOTKEY_HELP_TITLE_ID,
  MAP_ROTATE_LEFT_KEY,
  MAP_ROTATE_RIGHT_KEY,
  POSTURE_SHORTCUTS,
  REMOVE_LAST_WAYPOINT_KEY,
} from './tacticalShortcuts';

const HINT_STORAGE_KEY = 'mekstation.camera.hotkeyHintSeen';
const COARSE_POINTER_QUERY = '(pointer: coarse)';

/** 2D pinch/pan (useMapInteraction) and 3D drag orbit (orbitPointer). */
const TOUCH_CAMERA =
  'On the 2D map, pinch to zoom and drag to pan. In 3D, drag to orbit.';
/** Battle surfaces route a model tap to inspect (GameplayLayout.mapPanel). */
const TOUCH_INSPECT = 'Tap a unit model to see its details.';

/**
 * Touch help for the host layout. Compact battle keeps the movement dock and
 * commit in the Orders panel; desktop battle keeps them in the current order;
 * the standard board toggles selection on tap and centres on double-tap.
 * Every layout commits through the composer's Lock In (BudgetResolver).
 */
function touchHelp(
  surface: ReturnType<typeof useBattleSurface>,
): readonly string[] {
  if (!surface)
    return [
      'Tap a hex to plot a move, then choose a mode in the movement orders and tap Lock In.',
      'Tap a unit to select it. Double-tap a unit on the 2D map to centre on it.',
      TOUCH_CAMERA,
    ];
  return [
    surface.desktop
      ? 'Tap a hex to plot a move, then choose a mode in the current order and tap Lock In.'
      : 'Tap a hex to plot a move, then open Orders to choose a mode and tap Lock In.',
    TOUCH_INSPECT,
    surface.desktop
      ? 'Tap the unit chip, or pick an ally in Team units, to focus the camera on it.'
      : 'Tap the Mech name to see your roster. Pick an ally to focus the camera or tap the focused ally to see the battlefield.',
    TOUCH_CAMERA,
  ];
}

/**
 * True while the primary pointer is coarse (touch). Read lazily like the
 * hint flag so the badge never flashes on touch; false during SSR.
 */
function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.(COARSE_POINTER_QUERY).matches === true,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const query = window.matchMedia(COARSE_POINTER_QUERY);
    setCoarse(query.matches);
    const onChange = (event: MediaQueryListEvent): void =>
      setCoarse(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);
  return coarse;
}

interface IHotkeyEntry {
  readonly keys: readonly string[];
  readonly description: string;
}

interface IHotkeyGroup {
  readonly title: string;
  readonly entries: readonly IHotkeyEntry[];
}

/**
 * The hotkey list. Movement, rotation and arc keys come from
 * `tacticalShortcuts`, the owner the listeners read.
 */
const HOTKEY_GROUPS: readonly IHotkeyGroup[] = [
  {
    title: 'Camera',
    entries: [
      {
        keys: ['W', 'A', 'S', 'D'],
        description: 'Pan the camera one hex at a time',
      },
      { keys: ['↑', '↓', '←', '→'], description: 'Same as WASD (arrow keys)' },
      { keys: ['+'], description: 'Zoom in (10% per press)' },
      { keys: ['-'], description: 'Zoom out (10% per press)' },
      { keys: ['Space'], description: 'Recenter on the selected unit' },
      {
        keys: [MAP_ROTATE_LEFT_KEY, MAP_ROTATE_RIGHT_KEY],
        description: 'Rotate the tabletop or isometric view (map focused)',
      },
    ],
  },
  {
    title: 'Movement',
    entries: [
      ...POSTURE_SHORTCUTS.map((shortcut) => ({
        keys: [shortcut.key],
        description: `Add ${shortcut.label} (when legal)`,
      })),
      {
        keys: [REMOVE_LAST_WAYPOINT_KEY],
        description: 'Remove the last waypoint',
      },
    ],
  },
  {
    title: 'Overlays',
    entries: [
      { keys: ['M'], description: 'Toggle the minimap' },
      { keys: [ARC_TOGGLE_LABEL], description: 'Toggle firing arcs' },
      { keys: ['L'], description: 'Toggle line-of-sight lines' },
    ],
  },
  {
    title: 'Combat',
    entries: [
      {
        keys: ['1', '…', '5'],
        description: 'Select weapon slots (when defined)',
      },
    ],
  },
  {
    title: 'Help',
    entries: [
      { keys: ['?'], description: 'Open or close this help overlay' },
      { keys: ['Esc'], description: 'Close modals and clear hover state' },
    ],
  },
];

/**
 * Render a single key-cap chip. Small standalone sub-component so
 * the main overlay body reads linearly.
 */
function KeyCap({ label }: { label: string }): React.ReactElement {
  return (
    <kbd className="border-border-theme bg-surface-base text-text-theme-primary inline-flex min-w-[22px] items-center justify-center rounded border px-1.5 py-0.5 font-mono text-xs shadow-sm">
      {label}
    </kbd>
  );
}

export interface HotkeyHelpOverlayProps {
  /** Is the overlay open right now (controlled by the host). */
  readonly open: boolean;
  /** Callback fired when the overlay wants to close itself. */
  readonly onClose: () => void;
}

/**
 * Focus lifecycle for the help dialog: focus Close on open, pull escaped
 * focus back, swallow keys aimed outside the dialog (body or window) except
 * `?`, close on such an Escape, and refocus a still mounted opener on close.
 */
function useHelpModalFocus(
  open: boolean,
  dialogRef: React.RefObject<HTMLDivElement | null>,
  closeRef: React.RefObject<HTMLButtonElement | null>,
  onClose: () => void,
): void {
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const focusInside = (): void => (closeRef.current ?? dialog).focus();
    focusInside();
    const onFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Node && !dialog.contains(event.target))
        focusInside();
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      if (
        opener instanceof HTMLElement &&
        opener !== document.body &&
        opener.isConnected &&
        !dialog.contains(opener)
      )
        opener.focus({ preventScroll: true });
    };
  }, [open, dialogRef, closeRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDownCapture = (event: KeyboardEvent): void => {
      const dialog = dialogRef.current;
      if (!dialog || event.key === '?') return;
      if (event.target instanceof Node && dialog.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') onClose();
      else (closeRef.current ?? dialog).focus();
    };
    window.addEventListener('keydown', onKeyDownCapture, true);
    return () => window.removeEventListener('keydown', onKeyDownCapture, true);
  }, [open, dialogRef, closeRef, onClose]);
}

export function HotkeyHelpOverlay({
  open,
  onClose,
}: HotkeyHelpOverlayProps): React.ReactElement | null {
  // Mark the hint as "seen" the first time the overlay is ever
  // opened. We do this as a side-effect of `open === true` so either
  // the user pressing `?` OR the host opening the modal
  // programmatically counts.
  useEffect(() => {
    if (!open) return;
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(HINT_STORAGE_KEY, '1');
    } catch {
      // localStorage can throw in locked-down contexts (Safari
      // private mode, etc.). Ignoring is safe — the worst outcome is
      // that the hint reappears next session.
    }
  }, [open]);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useHelpModalFocus(open, dialogRef, closeRef, onClose);
  const coarse = useCoarsePointer();
  const surface = useBattleSurface();

  if (!open) return null;

  return (
    <div
      className="bg-surface-deep/70 absolute inset-0 z-40 flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="hotkey-help-overlay-backdrop"
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="border-border-theme bg-surface-deep max-h-[80vh] w-full max-w-md overflow-y-auto rounded-lg border p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(event) => {
          // `?` reaches the board hook, which toggles help closed.
          if (event.key === '?') return;
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          } else trapFocus(event, false);
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={HOTKEY_HELP_TITLE_ID}
        data-testid="hotkey-help-overlay"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2
            id={HOTKEY_HELP_TITLE_ID}
            className="text-text-theme-primary text-lg font-semibold"
          >
            {coarse ? 'Touch and Keyboard Help' : 'Keyboard Shortcuts'}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="text-text-theme-secondary hover:bg-surface-base rounded px-2 py-1 text-sm"
            aria-label="Close shortcuts help"
            data-testid="hotkey-help-close"
          >
            Close
          </button>
        </div>

        <div className="flex flex-col gap-4">
          {coarse && (
            <section data-testid="hotkey-group-touch">
              <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-amber-300 uppercase">
                Touch
              </h3>
              <ul className="text-text-theme-secondary flex list-disc flex-col gap-1 pl-4 text-sm">
                {touchHelp(surface).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          )}
          {surface && (
            <section data-testid="hotkey-group-battle-screen">
              <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-amber-300 uppercase">
                {BATTLE_SCREEN_GUIDE_TITLE}
              </h3>
              <ul className="text-text-theme-secondary flex list-disc flex-col gap-1 pl-4 text-sm">
                {!coarse && <li>{BATTLE_SCREEN_POINTER_GUIDE}</li>}
                {BATTLE_SCREEN_GUIDE.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <ShotSymbolKey />
            </section>
          )}
          {HOTKEY_GROUPS.map((group) => (
            <section
              key={group.title}
              data-testid={`hotkey-group-${group.title.toLowerCase()}`}
            >
              <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-amber-300 uppercase">
                {group.title}
              </h3>
              <ul className="flex flex-col gap-1">
                {group.entries.map((entry, idx) => (
                  <li
                    key={`${group.title}-${idx}`}
                    className="text-text-theme-primary flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="flex flex-wrap items-center gap-1">
                      {entry.keys.map((k, i) => (
                        <React.Fragment key={`${group.title}-${idx}-${i}`}>
                          <KeyCap label={k} />
                          {i < entry.keys.length - 1 && (
                            <span className="text-text-theme-muted">/</span>
                          )}
                        </React.Fragment>
                      ))}
                    </span>
                    <span className="text-text-theme-secondary text-right">
                      {entry.description}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Small badge telling first-time users about the `?` shortcut.
 * Host renders this once; it auto-hides the first time it is shown
 * and never reappears afterwards.
 */
export function HotkeyHintBadge(): React.ReactElement | null {
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(HINT_STORAGE_KEY) !== '1';
    } catch {
      return false;
    }
  });
  // The badge only teaches the `?` key, so touch screens skip it without
  // marking it seen (a later keyboard session still gets the hint).
  const coarse = useCoarsePointer();
  const shown = visible && !coarse;

  // Auto-dismiss after ~8 seconds so the badge is unobtrusive. We
  // also set the storage flag as part of auto-dismiss so a user who
  // ignored the badge still won't see it again next session.
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(HINT_STORAGE_KEY, '1');
      } catch {
        // ignore — see note in HotkeyHelpOverlay useEffect
      }
      setVisible(false);
    }, 8000);
    return () => window.clearTimeout(t);
  }, [shown]);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(HINT_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    setVisible(false);
  }, []);

  if (!shown) return null;

  return (
    <div
      className="border-border-theme bg-surface-deep/90 text-text-theme-primary pointer-events-auto absolute top-2 right-auto bottom-auto left-2 flex items-center justify-center gap-2 rounded-full border px-2 py-1 text-[11px] whitespace-nowrap shadow-lg lg:top-auto lg:right-auto lg:bottom-4 lg:left-1/2 lg:-translate-x-1/2 lg:px-3 lg:py-1.5 lg:text-xs"
      data-testid="hotkey-hint-badge"
      data-map-fit-inset
      role="status"
    >
      <span className="lg:hidden">
        Press <KeyCap label="?" /> for shortcuts.
      </span>
      <span className="hidden lg:inline">
        Press <KeyCap label="?" /> for shortcuts.{' '}
        <KeyCap label={ARC_TOGGLE_LABEL} /> arcs, <KeyCap label="L" /> LOS.
      </span>
      <button
        type="button"
        onClick={dismiss}
        className="text-text-theme-secondary hover:bg-surface-base rounded px-1"
        aria-label="Dismiss shortcut hint"
      >
        <AppIcon name="close" size="inline" aria-hidden="true" />
      </button>
    </div>
  );
}

export { HINT_STORAGE_KEY };
