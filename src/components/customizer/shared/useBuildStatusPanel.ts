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
  deferRequest = false,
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
    // Wait through "Checking". If validation settles without a button,
    // retire the request so it cannot steal focus on a later edit.
    if (deferRequest || openRequest === handledOpenRequest.current) return;
    handledOpenRequest.current = openRequest;
    if (!trigger.current) return;
    const opener = document.activeElement;
    returnFocus.current =
      opener instanceof HTMLElement && opener !== document.body ? opener : null;
    setShowAll(true);
    setLayout(measureStatusPanelLayout(trigger.current));
  }, [openRequest, deferRequest]);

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
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    // The same dismissal cancels a pending request during validation.
    const pending = deferRequest && openRequest !== handledOpenRequest.current;
    if (!open && !pending) return;
    const dismiss = (): void => {
      handledOpenRequest.current = openRequest;
      setLayout(null);
    };
    const outside = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (
        !(root.current ?? trigger.current)?.contains(target) &&
        !panel.current?.contains(target)
      )
        dismiss();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        dismiss();
        if (open) {
          event.preventDefault();
          restoreFocus();
        }
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, openRequest, deferRequest]);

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
