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

/** Shared positioning, dismissal and focus return for Build Status triggers. */
export function useBuildStatusPanel(openRequest = 0): IBuildStatusPanel {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [layout, setLayout] = useState<StatusPanelLayout>({
    mode: 'popover',
    left: 0,
    top: 0,
    width: 384,
    maxHeight: 400,
  });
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
    if (openRequest === handledOpenRequest.current) return;
    handledOpenRequest.current = openRequest;
    const opener = document.activeElement;
    returnFocus.current =
      opener instanceof HTMLElement && opener !== document.body ? opener : null;
    setShowAll(true);
    setOpen(true);
  }, [openRequest]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = (): void => {
      if (trigger.current) setLayout(measureStatusPanelLayout(trigger.current));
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
        setOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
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

  const close = (): void => setOpen(false);
  const closeAndRestore = (): void => {
    close();
    restoreFocus();
  };
  const toggle = (): void => {
    returnFocus.current = null;
    setShowAll(false);
    setOpen((value) => !value);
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
      layout,
      showAll,
      onShowAll: () => setShowAll(true),
      onDismiss: close,
      onCloseButton: closeAndRestore,
    },
  };
}
