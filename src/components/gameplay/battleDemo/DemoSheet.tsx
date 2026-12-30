/** Keep focus and scrolling in one compact battle tool at a time.
 */
import React, { useLayoutEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import scroll from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
import { BattleLayer } from '../compactBattle/BattleWindow';
import styles from './DemoSheet.module.css';

export enum DemoTool {
  Log = 'Timeline',
  Roster = 'Units',
  Stage = 'Turn Sequence',
  Details = 'Action Details',
  Options = 'Playback Options',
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
  const options = tool === DemoTool.Options;
  const inspector = tool === DemoTool.Log || tool === DemoTool.Roster;
  const title = heading ?? (inspector ? 'Battle Log' : tool);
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
    <BattleLayer
      at="tools"
      ref={ref}
      data-demo-inspector={inspector || undefined}
      data-battle-panel="guide"
      aria-labelledby={headingId}
      aria-live={inline ? 'polite' : undefined}
      className={
        inline ? styles.details : options ? styles.options : styles.sheet
      }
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
      <div
        className={
          options || inspector
            ? styles.closeTool
            : 'border-tactical-border flex shrink-0 items-center justify-between gap-[4px] border-b pl-[8px]'
        }
      >
        <div className={options || inspector ? 'sr-only' : styles.title}>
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
          title="Close"
          className="grid size-[44px] shrink-0 place-items-center p-0!"
          onClick={onClose}
        >
          <AppIcon name="close" size="toolbar" />
        </button>
      </div>
      {tool === DemoTool.Stage ? (
        <div className={scroll.gmFields}>
          <BattleScrollRim className={scroll.rim} />
          <div data-battle-scroll="" className={styles.body}>
            {children}
          </div>
        </div>
      ) : (
        <div className={inspector ? styles.inspector : styles.body}>
          {children}
        </div>
      )}
    </BattleLayer>
  );
}
