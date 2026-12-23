/** Keep focus and scrolling in one compact battle tool at a time.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useLayoutEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import styles from './DemoSheet.module.css';

export enum DemoTool {
  Log = 'Timeline',
  Roster = 'Units',
  Stage = 'Turn sequence',
  Details = 'Action details',
  Options = 'Playback options',
}

export interface IDemoSheetControls {
  restoreFocus: () => void;
  onClose: () => void;
}

export function DemoSheet({
  tool,
  restoreFocus,
  onClose,
  children,
  heading,
  subtitle,
}: IDemoSheetControls & {
  tool: DemoTool;
  heading?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = React.useId();
  const inline = tool === DemoTool.Details;
  const inspector = tool === DemoTool.Log || tool === DemoTool.Roster;
  const title = heading ?? (inspector ? 'Battle log' : tool);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) {
      if (inline) dialog.show();
      else dialog.showModal();
    }
    return () => {
      dialog.close();
      restoreFocus();
    };
  }, [restoreFocus, inline]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      aria-live={inline ? 'polite' : undefined}
      className={`${inline ? styles.details : styles.sheet} bg-tactical-surface text-tactical-text border-tactical-border`}
      onKeyDown={(event) => {
        if (inline && event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          onClose();
      }}
    >
      <div className="border-tactical-border flex shrink-0 items-center justify-between gap-[4px] border-b px-[8px]">
        <div className={styles.title}>
          <h2
            id={headingId}
            className="text-tactical-text-strong leading-tight font-semibold"
          >
            {title}
          </h2>
          {subtitle && (
            <div className={styles.subtitle + ' text-tactical-text-secondary'}>
              {subtitle}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label="Close"
          className="hover:bg-tactical-surface-hover grid size-[44px] shrink-0 place-items-center p-0!"
          onClick={onClose}
        >
          <AppIcon name="close" size="toolbar" />
        </button>
      </div>
      <div className={inspector ? styles.inspector : styles.body}>
        {children}
      </div>
    </dialog>
  );
}
