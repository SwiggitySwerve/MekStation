/** @spec openspec/specs/unit-info-banner/spec.md */
import { useEffect, useId, useRef, useState, type RefObject } from 'react';

import {
  measureStatusPanelLayout,
  type StatusPanelLayout,
} from './statusPanelLayout';

/** The props every Build Status panel takes from its trigger's hook. */
export interface IBuildStatusPanelProps {
  readonly id: string;
  readonly panelRef: RefObject<HTMLDivElement | null>;
  readonly layout: StatusPanelLayout;
  readonly showAll: boolean;
  readonly onShowAll: () => void;
  /** Closes without moving focus (scrim press, fix action). */
  readonly onDismiss: () => void;
  /** Closes and returns focus to the opener (close button). */
  readonly onCloseButton: () => void;
}

export interface IBuildStatusPanel {
  readonly open: boolean;
  /** Group around the trigger; presses inside it never count as outside. */
  readonly root: RefObject<HTMLDivElement | null>;
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly close: () => void;
  readonly toggle: () => void;
  readonly showAll: boolean;
  readonly panelProps: IBuildStatusPanelProps;
}

/**
 * What `panelProps.layout` holds while closed. Never rendered: callers mount
 * the panel only while `open`, which is measured before it first renders.
 */
const CLOSED_LAYOUT: StatusPanelLayout = { mode: 'sheet' };

/** Shared positioning, dismissal and focus return for Build Status triggers. */
export function useBuildStatusPanel(
  openRequest = 0,
  hasTrigger = true,
): IBuildStatusPanel {
  const [showAll, setShowAll] = useState(false);
  // Open while there is a layout: the panel is measured before it first
  // renders, so a phone never sees the desktop popover for a frame.
  const [layout, setLayout] = useState<StatusPanelLayout | null>(null);
  const open = layout !== null;
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const id = useId();
  const restoreFocus = (): void => {
    const opener = returnFocus.current;
    (opener?.isConnected ? opener : trigger.current)?.focus({
      preventScroll: true,
    });
  };
  const handledOpenRequest = useRef(openRequest);
  useEffect(() => {
    // A request can arrive while the static "Checking" label replaces the
    // button. Consume it only once the button is back and can be measured.
    if (
      !hasTrigger ||
      openRequest === handledOpenRequest.current ||
      !trigger.current
    )
      return;
    handledOpenRequest.current = openRequest;
    const opener = document.activeElement;
    returnFocus.current =
      opener instanceof HTMLElement && opener !== document.body ? opener : null;
    setShowAll(true);
    setLayout(measureStatusPanelLayout(trigger.current));
  }, [openRequest, hasTrigger]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = (): void => {
      if (!trigger.current) return;
      const next = measureStatusPanelLayout(trigger.current);
      setLayout((current) => current && next);
    };
    updatePosition();
    // First fix action, else the close button (nothing to fix).
    (
      panel.current?.querySelector<HTMLButtonElement>(
        '[data-validation-fix]',
      ) ??
      panel.current?.querySelector<HTMLButtonElement>('[data-validation-close]')
    )?.focus({ preventScroll: true });
    const outside = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (
        !(root.current ?? trigger.current)?.contains(target) &&
        !panel.current?.contains(target)
      )
        setLayout(null);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setLayout(null);
        restoreFocus();
      }
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const close = (): void => setLayout(null);
  const closeAndRestore = (): void => {
    close();
    restoreFocus();
  };
  const toggle = (): void => {
    returnFocus.current = null;
    setShowAll(false);
    if (open) close();
    else if (trigger.current)
      setLayout(measureStatusPanelLayout(trigger.current));
  };
  return {
    open,
    root,
    trigger,
    close,
    toggle,
    showAll,
    panelProps: {
      id,
      panelRef: panel,
      layout: layout ?? CLOSED_LAYOUT,
      showAll,
      onShowAll: () => setShowAll(true),
      onDismiss: close,
      onCloseButton: closeAndRestore,
    },
  };
}
