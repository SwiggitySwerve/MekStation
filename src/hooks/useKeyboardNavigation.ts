/**
 * Keyboard navigation for tab lists.
 */

import { useCallback } from 'react';

type TabIndexResolver = (currentIndex: number, tabCount: number) => number;

const TAB_INDEX_BY_KEY: Readonly<Record<string, TabIndexResolver>> = {
  ArrowLeft: (currentIndex, tabCount) =>
    currentIndex > 0 ? currentIndex - 1 : tabCount - 1,
  ArrowRight: (currentIndex, tabCount) =>
    currentIndex < tabCount - 1 ? currentIndex + 1 : 0,
  Home: () => 0,
  End: (_currentIndex, tabCount) => tabCount - 1,
};

/**
 * Hook for tab keyboard navigation
 */
export function useTabKeyboardNavigation(
  tabs: readonly { id: string }[],
  activeTabId: string,
  onTabChange: (tabId: string) => void,
): (e: React.KeyboardEvent) => void {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const currentIndex = tabs.findIndex((t) => t.id === activeTabId);
      if (currentIndex === -1) return;

      const resolveIndex = TAB_INDEX_BY_KEY[e.key];
      if (!resolveIndex) return;

      e.preventDefault();
      onTabChange(tabs[resolveIndex(currentIndex, tabs.length)].id);
    },
    [tabs, activeTabId, onTabChange],
  );

  return handleKeyDown;
}
