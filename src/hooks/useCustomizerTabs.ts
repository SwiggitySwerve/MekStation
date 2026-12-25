/**
 * useCustomizerTabs hook
 *
 * Per-type tab state management for the customizer.  Every
 * per-type customizer delegates its tab-state logic here. Changing tabs loses no
 * edits, since they live in the unit's store, so it asks nothing.
 */

import { useState, useCallback, useLayoutEffect, useRef } from 'react';

import {
  TabSpec,
  filterVisibleTabs,
} from '@/components/customizer/shared/TabSpec';

// =============================================================================
// Types
// =============================================================================

export interface UseCustomizerTabsOptions<TState> {
  /** Full spec list (may include conditionally-hidden tabs) */
  specs: TabSpec<TState>[];

  /** Current store state snapshot, evaluated against each spec.visibleWhen */
  state: TState;

  /** Tab id to activate; a new value activates that tab */
  initialTabId?: string;

  /** Called only when a visible tab change is accepted. */
  onTabChange?: (tabId: string) => void;
}

export interface UseCustomizerTabsResult<TState> {
  /** Filtered visible tab specs — pass these to the tab-bar renderer */
  visibleSpecs: TabSpec<TState>[];

  /** Currently active tab id */
  activeTab: string;

  /** Change the active tab */
  setActiveTab: (tabId: string) => void;

  /**
   * True when the active tab id is not present in visibleSpecs (e.g. the
   * active tab was hidden by a visibleWhen predicate flip).  The customizer
   * should reset to the first visible tab in this case.
   */
  activeTabIsHidden: boolean;
}

// =============================================================================
// Hook
// =============================================================================

/**
 * Manages tab state for a single per-type customizer.
 *
 * Usage:
 * ```tsx
 * const { visibleSpecs, activeTab, setActiveTab } = useCustomizerTabs({ specs: AEROSPACE_TABS, state: aerospaceSnapshot });
 * ```
 */
export function useCustomizerTabs<TState>({
  specs,
  state,
  initialTabId,
  onTabChange,
}: UseCustomizerTabsOptions<TState>): UseCustomizerTabsResult<TState> {
  // Derive the visible tab list from specs + current state
  const visibleSpecs = filterVisibleTabs(specs, state);

  // Determine the default active tab: prefer initialTabId if it exists in the
  // visible set, otherwise fall back to the first visible tab.
  const defaultTabId =
    initialTabId && visibleSpecs.some((s) => s.id === initialTabId)
      ? initialTabId
      : (visibleSpecs[0]?.id ?? '');

  const [activeTab, setActiveTabRaw] = useState<string>(defaultTabId);
  // The address can name another tab later: a link, or the Back button.
  const [requestedTabId, setRequestedTabId] = useState(initialTabId);
  if (requestedTabId !== initialTabId) {
    setRequestedTabId(initialTabId);
    setActiveTabRaw(defaultTabId);
  }

  const committed = useRef({
    activeTab,
    visibleIds: visibleSpecs.map((spec) => spec.id),
    onTabChange,
  });
  useLayoutEffect(() => {
    committed.current = {
      activeTab,
      visibleIds: visibleSpecs.map((spec) => spec.id),
      onTabChange,
    };
  });

  // It reads committed UI state, so it cannot route a tab that disappeared.
  const setActiveTab = useCallback((tabId: string) => {
    const source = committed.current;
    if (!source.visibleIds.includes(tabId) || tabId === source.activeTab)
      return;
    // Linearize accepted navigation before a reentrant callback/click.
    committed.current = { ...source, activeTab: tabId };
    setActiveTabRaw(tabId);
    source.onTabChange?.(tabId);
  }, []);

  const activeTabIsHidden = !visibleSpecs.some((s) => s.id === activeTab);

  return {
    visibleSpecs,
    activeTab,
    setActiveTab,
    activeTabIsHidden,
  };
}
