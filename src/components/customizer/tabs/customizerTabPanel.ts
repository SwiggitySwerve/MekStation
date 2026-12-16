import workbenchStyles from '../CustomizerWorkbench.module.css';

/** @spec openspec/specs/customizer-tabs/spec.md */
export function customizerTabId(tabId: string): string {
  return `customizer-tab-${tabId}`;
}

export function customizerPanelId(tabId: string): string {
  return `tabpanel-${tabId}`;
}

/** The active tab names its panel even when the phone picker is closed. */
export function customizerPanelProps(tabId: string): {
  id: string;
  role: 'tabpanel';
  'aria-labelledby': string;
  tabIndex: -1;
} {
  return {
    id: customizerPanelId(tabId),
    role: 'tabpanel',
    'aria-labelledby': customizerTabId(tabId),
    tabIndex: -1,
  };
}

/** Phone Preview supplies its own gutters and replaces the editor's static readouts. */
export function nonMechPanelProps(
  tabId: string,
): ReturnType<typeof customizerPanelProps> & { className: string } {
  return {
    ...customizerPanelProps(tabId),
    className: `${workbenchStyles.familyPanel} min-h-0 min-w-0 flex-1 overflow-auto p-4 ${tabId === 'preview' ? 'max-sm:p-0' : ''}`,
  };
}

export function editorStatsClass(tabId: string): string {
  return tabId === 'preview' ? 'max-sm:hidden' : '';
}

/**
 * Focus the section a fix button opened once it renders, so keyboard users
 * land where the fix is (issue-aware navigation does this itself).
 */
export function focusTabPanel(tabId: string): void {
  let tries = 0;
  const attempt = (): void => {
    const panel = document.getElementById(customizerPanelId(tabId));
    if (panel && panel.getClientRects().length > 0) {
      panel.focus({ preventScroll: true });
      return;
    }
    if (++tries < 30) window.requestAnimationFrame(attempt);
  };
  window.requestAnimationFrame(attempt);
}
