/**
 * Reading drawer for the floating event log: a native modal
 * <dialog> (top layer, so small backdrop-filter or overflow ancestors cannot
 * clip it). Opening focuses the search box, on touch the close button; Escape, the close button, the
 * native cancel request and a click on the backdrop all close it, and a
 * close from inside returns focus to the trigger.
 */
import React, { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { AppIcon } from '@/components/ui/AppIcon';
import { FOCUS_RING_INSET_CLASSES } from '@/utils/accessibility';
import { plural } from '@/utils/formatting/plural';

import styles from './EventLogDrawer.module.css';

export interface EventLogDrawerProps {
  readonly eventCount: number;
  readonly entryCount: number;
  readonly onClose: () => void;
  readonly onJumpToLatest?: () => void;
  readonly onClearSearch?: () => void;
  /** Where focus returns when the drawer closes from inside. */
  readonly returnFocusRef: React.RefObject<HTMLElement | null>;
  readonly children: React.ReactNode;
}

export function EventLogDrawer({
  eventCount,
  entryCount,
  onClose,
  onJumpToLatest,
  onClearSearch,
  returnFocusRef,
  children,
}: EventLogDrawerProps): React.ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const dismiss = () => {
    if (!onClearSearch) return onClose();
    onClearSearch();
    dialogRef.current
      ?.querySelector<HTMLInputElement>('input[type=search]')
      ?.focus();
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const returnTo = returnFocusRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    // On touch the keyboard would cover the log somebody opened to read.
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    dialog
      .querySelector<HTMLElement>(
        touch ? '[data-testid="event-log-close"]' : 'input[type=search]',
      )
      ?.focus();
    return () => {
      // A close from inside (or the drawer unmounting with focus in it)
      // returns focus to the trigger; a parent closing it on another panel's
      // behalf does not steal focus from that panel.
      const hadFocus = dialog.contains(document.activeElement);
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      else dialog.removeAttribute('open');
      if (hadFocus) returnTo?.focus({ preventScroll: true });
    };
  }, [returnFocusRef]);

  // On the page itself: the menu it opens from styles every button inside it.
  return createPortal(
    <dialog
      ref={dialogRef}
      aria-label="Event Log"
      aria-modal="true"
      aria-describedby={headingId}
      className={`bg-surface-base border-border-theme text-text-theme-primary shadow-2xl ${styles.drawer}`}
      data-testid="event-log-drawer"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // An input that already handled Escape has prevented the default.
        event.stopPropagation();
        if (event.defaultPrevented) return;
        event.preventDefault();
        dismiss();
      }}
      onClose={(event) => {
        // A native close can bypass Escape and the drawer buttons. Ignore a
        // queued close from a cleanup if the same dialog is already open again.
        if (!event.currentTarget.open) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          onClose();
        }
      }}
    >
      <div
        className={`border-border-theme-subtle flex min-h-14 shrink-0 items-center gap-2 border-b px-3 ${styles.heading}`}
      >
        <AppIcon name="list" size="inline" aria-hidden="true" />
        <div
          id={headingId}
          className={`min-w-0 flex-1 tabular-nums ${styles.counts}`}
        >
          <h2 className="text-base font-semibold" data-testid="event-log-count">
            Event Log ({eventCount})
          </h2>
          <p className="text-text-theme-secondary text-sm">
            {entryCount !== eventCount && (
              <>
                {entryCount < eventCount && 'Grouped into '}
                {plural(entryCount, 'entry', 'entries')}
              </>
            )}
            <span className={styles.order}>
              {entryCount === eventCount ? 'Newest first' : ' · newest first'}
            </span>
          </p>
        </div>
        {onJumpToLatest && (
          <button
            type="button"
            onClick={onJumpToLatest}
            aria-label="Jump to latest"
            title="Jump to latest"
            className={`text-text-theme-primary hover:bg-surface-raised inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded text-sm font-medium ${FOCUS_RING_INSET_CLASSES}`}
            data-testid="event-log-jump-latest"
          >
            <AppIcon name="arrow-up" size="inline" aria-hidden="true" />
            <span>Latest</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close event log"
          title="Close event log (Esc)"
          className={`text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised grid size-11 shrink-0 place-items-center rounded ${FOCUS_RING_INSET_CLASSES}`}
          data-testid="event-log-close"
        >
          <AppIcon name="close" size="inline" aria-hidden="true" />
        </button>
      </div>
      <div className={styles.body}>{children}</div>
    </dialog>,
    document.body,
  );
}
