/**
 * Customizer Tabs Component
 *
 * Tabbed navigation for unit configuration sections.
 * One scrollable row with 44px targets: words starting at the left, or with
 * `spread` icons and words over the whole width.
 */

import React, { useState, useRef, useEffect, useId } from 'react';

import {
  describeTabIssues,
  type TabIssueTitlesByTab,
} from '@/components/customizer/shared/tabIssueTitles';
import { AppIcon } from '@/components/ui/AppIcon';
import { SectionPicker } from '@/components/ui/SectionPicker';
import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';
import { ValidationCountsByTab } from '@/utils/validation/validationNavigation';

import workbenchStyles from '../CustomizerWorkbench.module.css';
import { DismissUnitLoadConfirmation } from '../shared/useUnitLoadFeedback';
import { SectionValidationBadge } from './CustomizerTabBadges';
import { customizerPanelId, customizerTabId } from './customizerTabPanel';
import {
  hasKeyboardFocus,
  TabIssueTooltip,
  tooltipFor,
  type BadgeTooltip,
} from './TabIssueTooltip';
/**
 * Customizer tab configuration
 */
export interface CustomizerTabConfig {
  /** Tab identifier */
  id: string;
  /** Tab label */
  label: string;
  /** Drawn before the label when the tabs are spread. */
  icon?: React.ReactNode;
  /** Is tab disabled */
  disabled?: boolean;
}

interface CustomizerTabsProps {
  tabs: CustomizerTabConfig[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  readOnly?: boolean;
  className?: string;
  /** Icons and labels over the whole width (the unit types other than BattleMechs). */
  spread?: boolean;
  validationCounts?: ValidationCountsByTab;
  /**
   * Titles of the issues behind each tab's badge. When present, hovering or
   * keyboard-focusing a tab with a badge lists them ("1 warning: Runs Hot").
   */
  issueTitles?: TabIssueTitlesByTab;
}

/**
 * Default customizer tabs
 *
 * Note: Weapons tab merged into Equipment tab per unify-equipment-tab change
 * Note: Preview tab added for record sheet generation per add-record-sheet-pdf-export change
 */
export const DEFAULT_CUSTOMIZER_TABS: CustomizerTabConfig[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'structure', label: 'Structure' },
  { id: 'armor', label: 'Armor' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'criticals', label: 'Critical Slots' },
  { id: 'fluff', label: 'Fluff' },
  { id: 'preview', label: 'Preview' },
];

/**
 * Customizer section tabs
 *
 * The bar that holds them draws the line underneath. Scroll indicators
 * appear when tabs overflow.
 */
export function CustomizerTabs({
  tabs,
  activeTab,
  onTabChange,
  readOnly = false,
  className = '',
  spread = false,
  validationCounts,
  issueTitles,
}: CustomizerTabsProps): React.ReactElement {
  const handleKeyDown = useTabKeyboardNavigation(tabs, activeTab, onTabChange);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [showLeftFade, setShowLeftFade] = useState(false);
  const [showRightFade, setShowRightFade] = useState(false);
  const dismissLoadConfirmation = React.useContext(DismissUnitLoadConfirmation);
  const [badgeTooltip, setBadgeTooltip] = useState<BadgeTooltip | null>(null);
  const tooltipId = useId();
  const currentIndex = tabs.findIndex((tab) => tab.id === activeTab);
  // The phone trigger badges only what the current section owns, exactly like
  // a wide tab; other sections' badges live in the open list and the totals in
  // the status row.
  const currentTab = tabs[currentIndex];
  const currentCounts = currentTab
    ? validationCounts?.[currentTab.id as keyof ValidationCountsByTab]
    : undefined;
  const currentIssuesId = `${tooltipId}-current-issues`;
  const hasCurrentIssues = !!(currentCounts?.errors || currentCounts?.warnings);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const selected = container?.querySelector<HTMLButtonElement>(
      '[role="tab"][aria-selected="true"]',
    );
    if (container?.contains(document.activeElement)) selected?.focus();
    const revealSelected = (): void => {
      selected?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    };
    revealSelected();
    const observer = new ResizeObserver(revealSelected);
    if (container) observer.observe(container);
    return () => observer.disconnect();
  }, [activeTab]);

  const scrollTabs = (direction: -1 | 1): void => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollBy({
      left: direction * Math.max(120, container.clientWidth * 0.6),
      behavior: 'smooth',
    });
  };

  // Check scroll position to show/hide fade indicators
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const checkScroll = () => {
      const { scrollLeft, scrollWidth, clientWidth } = container;
      const canScroll = scrollWidth > clientWidth;
      setShowLeftFade(canScroll && scrollLeft > 0);
      setShowRightFade(canScroll && scrollLeft < scrollWidth - clientWidth - 1);
    };

    checkScroll();
    container.addEventListener('scroll', checkScroll);
    window.addEventListener('resize', checkScroll);
    // Tabs can grow after mount (badges, layout switches) without the strip
    // itself resizing, so watch every tab as well as the strip.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(checkScroll);
    observer?.observe(container);
    for (const tab of Array.from(container.querySelectorAll('[role="tab"]')))
      observer?.observe(tab);

    return () => {
      container.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
      observer?.disconnect();
    };
  }, [tabs]);

  return (
    <SectionPicker
      className={`bg-surface-base relative ${className}`}
      label={currentTab?.label ?? 'Choose section'}
      position={currentIndex + 1}
      total={tabs.length}
      describedBy={hasCurrentIssues ? currentIssuesId : undefined}
      disabled={readOnly}
      onOpen={() => dismissLoadConfirmation?.()}
      listRef={scrollContainerRef}
      marks={
        currentTab &&
        hasCurrentIssues && (
          <SectionValidationBadge
            tabId={currentTab.id}
            label={currentTab.label}
            counts={currentCounts}
            issueLines={describeTabIssues(
              currentCounts,
              issueTitles?.[currentTab.id],
            )}
            validationId={currentIssuesId}
            onTooltipChange={setBadgeTooltip}
          />
        )
      }
    >
      {(sections) => (
        <>
          {/* Left overflow cue: fade plus chevron; pointer shortcut only, since
          arrow keys already move between tabs. */}
          {showLeftFade && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Scroll tabs left"
              data-testid="customizer-tabs-scroll-cue-left"
              className={workbenchStyles.sectionFadeLeft}
              onClick={() => scrollTabs(-1)}
            >
              <AppIcon name="chevron-left" size="inline" aria-hidden="true" />
            </button>
          )}

          {/* Tabs container */}
          <div
            {...sections.props}
            className={`${workbenchStyles.sectionTablist} ${sections.className} scrollbar-thumb-border-theme flex scroll-px-11 scrollbar-thin justify-start overflow-x-auto`}
            role="tablist"
            aria-orientation={sections.open ? 'vertical' : 'horizontal'}
            aria-label="Unit configuration tabs"
            onKeyDown={(event) => {
              if (
                sections.open &&
                ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
              ) {
                event.preventDefault();
                const choices = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]:not(:disabled)',
                  ),
                );
                const index = choices.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next = {
                  Home: 0,
                  End: choices.length - 1,
                  ArrowDown: (index + 1) % choices.length,
                  ArrowUp: (index - 1 + choices.length) % choices.length,
                };
                choices[next[event.key as keyof typeof next]]?.focus();
                return;
              }
              if (sections.open) return;
              if ((event.target as HTMLElement).getAttribute('role') === 'tab')
                handleKeyDown(event);
            }}
          >
            {tabs.map((tab) => {
              const counts =
                validationCounts?.[tab.id as keyof ValidationCountsByTab];
              const validationId = `customizer-tab-validation-${tab.id}`;
              const issueLines = describeTabIssues(
                counts,
                issueTitles?.[tab.id],
              );
              return (
                <div
                  key={tab.id}
                  className={`flex shrink-0 items-center ${spread ? 'sm:grow' : ''}`}
                >
                  <button
                    id={customizerTabId(tab.id)}
                    role="tab"
                    aria-selected={tab.id === activeTab}
                    aria-controls={customizerPanelId(tab.id)}
                    aria-label={tab.label}
                    aria-describedby={
                      counts?.errors || counts?.warnings
                        ? validationId
                        : undefined
                    }
                    onFocus={(event) => {
                      const badge =
                        event.currentTarget.querySelector('[data-tab-badge]');
                      if (
                        badge &&
                        issueLines.length > 0 &&
                        hasKeyboardFocus(event.currentTarget)
                      )
                        setBadgeTooltip(tooltipFor(tab.id, issueLines, badge));
                    }}
                    onBlur={() => setBadgeTooltip(null)}
                    tabIndex={tab.id === activeTab ? 0 : -1}
                    onClick={() => {
                      if (tab.disabled) return;
                      setBadgeTooltip(null);
                      onTabChange(tab.id);
                      if (sections.open) sections.close();
                    }}
                    disabled={tab.disabled}
                    // Keyboard focus is a cream 2px outline inset 6px (the
                    // scrolling strip would clip one outside the tab). That
                    // leaves a 2px gap above the 2px amber underline and 4px
                    // from a neighbouring tab, so it never reads as the active
                    // tab or touches its underline. The active tab is amber text
                    // on that underline alone, with no fill.
                    className={`${workbenchStyles.sectionTab} focus-visible:outline-text-theme-primary flex min-h-[44px] min-w-[72px] flex-shrink-0 flex-row items-center justify-center gap-2 border-b-2 px-2 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-6px] sm:min-h-[44px] sm:min-w-[44px] ${spread ? 'sm:flex-1' : 'sm:flex-none'} sm:flex-row sm:gap-2 sm:px-2 ${
                      tab.id === activeTab
                        ? 'text-accent border-accent bg-transparent'
                        : 'text-text-theme-secondary border-transparent bg-transparent'
                    } ${tab.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${readOnly ? 'pointer-events-none' : ''} `}
                  >
                    {spread && tab.icon}
                    <span className="text-xs sm:text-sm">{tab.label}</span>
                    {/* The check marks the current section in the open phone
                    list only, so it is not rendered otherwise. */}
                    {tab.id === activeTab && sections.open && (
                      <AppIcon
                        name="check"
                        size="inline"
                        className={workbenchStyles.sectionSelected}
                      />
                    )}
                    {validationCounts && (
                      <SectionValidationBadge
                        tabId={tab.id}
                        label={tab.label}
                        counts={counts}
                        issueLines={issueLines}
                        validationId={validationId}
                        onTooltipChange={setBadgeTooltip}
                      />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {badgeTooltip && (
            <TabIssueTooltip id={tooltipId} tooltip={badgeTooltip} />
          )}

          {/* Right overflow cue */}
          {showRightFade && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Scroll tabs right"
              data-testid="customizer-tabs-scroll-cue-right"
              className={workbenchStyles.sectionFadeRight}
              onClick={() => scrollTabs(1)}
            >
              <AppIcon name="chevron-right" size="inline" aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </SectionPicker>
  );
}
