import React, { useState, useRef, useEffect } from 'react';
/**
 * Unit Tab Component
 *
 * Individual tab with name, modification indicator, and close button.
 *
 * The unsaved-changes dot marks background tabs only: the active unit's save
 * state is on the Save button (its dot, label and description), so the
 * header never shows two unexplained dots for the same fact. The name stays
 * on one line and ends in an ellipsis when it does not fit (phones too); the
 * tab's accessible name and tooltip keep the full name, and the Overview
 * Identity card shows it in full. Phones drop the tech base badge so the
 * name fits; the tooltip still names the tech base.
 */

import { AppIcon } from '@/components/ui/AppIcon';
import { TechBaseBadge } from '@/components/ui/Badge';
import { TECH_BASE_MODE_LABELS } from '@/types/construction/TechBaseConfiguration';
import { getTechBaseModeBadge } from '@/utils/colors/techBaseColors';

import type { TabDisplayInfo } from './tabTypes';

interface UnitTabProps {
  /** Tab data */
  tab: TabDisplayInfo;
  /** Is this the active tab */
  isActive: boolean;
  /** Can this tab be closed */
  canClose: boolean;
  /** Called when tab is clicked */
  onSelect: () => void;
  /** Called when close button is clicked */
  onClose: () => void;
  /** Called when tab is renamed */
  onRename: (name: string) => void;
}

/**
 * Individual unit tab component
 */
export function UnitTab({
  tab,
  isActive,
  canClose,
  onSelect,
  onClose,
  onRename,
}: UnitTabProps): React.ReactElement {
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(tab.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActive) return;
    const reveal = (): void => {
      tabRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    const tablist = tabRef.current?.parentElement;
    if (tablist) observer.observe(tablist);
    return () => observer.disconnect();
  }, [isActive, tab.name]);

  // Focus input when entering edit mode
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleDoubleClick = () => {
    setEditName(tab.name);
    setIsEditing(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      submitRename();
    } else if (e.key === 'Escape') {
      cancelRename();
    }
  };

  const submitRename = () => {
    const trimmedName = editName.trim();
    if (trimmedName && trimmedName !== tab.name) {
      onRename(trimmedName);
    }
    setIsEditing(false);
  };

  const cancelRename = () => {
    setEditName(tab.name);
    setIsEditing(false);
  };

  const handleCloseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
  };

  return (
    <div
      ref={tabRef}
      className={`group rounded-t-tag flex min-h-11 max-w-[220px] min-w-[140px] shrink-0 items-center gap-1 border-b-2 pl-2 transition-colors lg:max-w-[320px] ${isActive ? 'max-sm:w-full max-sm:max-w-full max-sm:min-w-0 max-sm:gap-0 max-sm:pl-1' : ''} ${
        isActive
          ? 'border-accent bg-surface-raised text-text-theme-primary'
          : 'text-text-theme-secondary [@media(hover:hover)]:hover:text-text-theme-primary border-transparent bg-transparent'
      } `}
    >
      {/* Tab name or input */}
      <div className="min-w-0 flex-1">
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={submitRename}
            onKeyDown={handleKeyDown}
            className="bg-surface-raised text-text-theme-primary focus-visible:ring-accent rounded-control w-full px-1 py-0.5 text-sm outline-none focus-visible:ring-2"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <button
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={tab.name}
            tabIndex={isActive ? 0 : -1}
            title={[
              tab.name,
              tab.techBaseMode && TECH_BASE_MODE_LABELS[tab.techBaseMode],
              'Double-click to rename',
            ]
              .filter(Boolean)
              .join(' \u00b7 ')}
            onClick={onSelect}
            onDoubleClick={handleDoubleClick}
            className="focus-visible:outline-text-theme-primary rounded-control flex min-h-11 w-full min-w-0 items-center gap-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px] max-sm:!px-0 max-sm:!py-0 max-sm:leading-4"
          >
            <span
              data-unit-tab-name
              className="min-w-0 truncate max-sm:text-xs max-sm:leading-tight max-sm:font-normal"
            >
              {tab.name}
            </span>
            {tab.techBaseMode && (
              <span className="flex shrink-0 max-sm:hidden [&>span]:!px-1 [&>span]:!py-0 [&>span]:!text-xs">
                <TechBaseBadge {...getTechBaseModeBadge(tab.techBaseMode)} />
              </span>
            )}
          </button>
        )}
      </div>

      {/* Modified indicator: background tabs only (see above). */}
      {tab.isModified && !isActive && !isEditing && (
        <span
          role="img"
          aria-label="Changes not saved to library"
          title="Changes not saved to library"
          data-unsaved-dot
          className="bg-accent h-2 w-2 flex-shrink-0 rounded-full"
        />
      )}

      {/* Close button - Chrome style, a 44px target with a visible hover and
          press fill that shows on the raised active tab too. */}
      {canClose && !isEditing && (
        <button
          onClick={handleCloseClick}
          className="text-text-theme-secondary hover:bg-border-theme active:bg-border-theme-strong hover:text-text-theme-primary rounded-control flex h-11 w-11 shrink-0 items-center justify-center !p-0 transition-colors"
          title="Close (Ctrl+W)"
          aria-label={`Close ${tab.name}`}
        >
          <AppIcon name="close" size="inline" />
        </button>
      )}
    </div>
  );
}
