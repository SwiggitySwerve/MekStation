/**
 * Tab issue notice
 *
 * One compact line above a section's content that says what the tab's badge
 * counts and how to fix it ("1 warning: Runs Hot \u2014 add heat sinks in
 * Cooling"), with a link that opens the build status panel for everything.
 * Wording comes from `getTabIssueNotice`; the editor renders it once for the
 * active tab, so no tab shows its own copy.
 */

import React from 'react';

import type { TabIssueNotice as TabIssueNoticeData } from './tabIssueTitles';

import {
  BUILD_STATUS_KIND_TEXT_CLASS,
  BuildStateIcon,
} from './BuildStatusLabel';
import { buildStatusCountText } from './buildStatusSummary';
import { focusIssueTarget, type IssueTarget } from './tabIssueTargets';

/** A quiet in-sentence link: dotted underline, solid on hover or focus. */
const HINT_LINK =
  'text-text-theme-primary hover:text-accent focus-visible:ring-accent rounded-control !p-0 underline decoration-dotted underline-offset-4 transition-colors hover:decoration-solid focus-visible:ring-2 focus-visible:outline-none [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center';

/** The fix text, with the words that name its section turned into a link. */
function HintText({
  hint,
  target,
}: {
  hint: string;
  target?: IssueTarget;
}): React.ReactElement {
  const at = target ? hint.indexOf(target.text) : -1;
  if (!target || at < 0) return <>{hint}</>;
  return (
    <>
      {hint.slice(0, at)}
      <button
        type="button"
        className={HINT_LINK}
        aria-label={`Go to ${target.text}`}
        data-testid="tab-issue-notice-target"
        onClick={() => focusIssueTarget(target.id)}
      >
        {target.text}
      </button>
      {hint.slice(at + target.text.length)}
    </>
  );
}

interface TabIssueNoticeProps {
  readonly notice: TabIssueNoticeData;
  /** Opens the build status panel. */
  readonly onShowAll: () => void;
  readonly className?: string;
  /** Issue already named in full by the status row. */
  readonly statusRowIssue?: string;
  /** Keep the remedy in reach while a live model shares the workspace. */
  readonly compact?: boolean;
}

export function TabIssueNotice({
  notice,
  onShowAll,
  className = '',
  statusRowIssue,
  compact = false,
}: TabIssueNoticeProps): React.ReactElement {
  const repeated =
    statusRowIssue &&
    notice.summary ===
      `${buildStatusCountText('warning', 1)}: ${statusRowIssue}`;
  const remedy = compact && repeated && notice.hint && notice.hintTarget;
  return (
    <section
      aria-label="Issues on this tab"
      data-testid="tab-issue-notice"
      data-severity={notice.severity}
      className={`bg-surface-base border-edge-box flex shrink-0 flex-wrap items-center gap-x-3 border-b pr-1 pl-3 sm:pl-4 ${remedy ? '' : 'py-1'} ${repeated && !remedy ? 'max-sm:hidden' : ''} ${className}`}
    >
      <p
        className={`flex min-w-0 flex-1 gap-2 text-sm leading-5 ${remedy ? 'items-center' : 'basis-60 items-start'}`}
      >
        <span className="mt-0.5 flex shrink-0">
          <BuildStateIcon state={notice.severity} />
        </span>
        <span className="min-w-0">
          <span
            className={
              remedy
                ? 'sr-only'
                : `${BUILD_STATUS_KIND_TEXT_CLASS[notice.severity]} font-normal max-sm:line-clamp-2`
            }
            role="note"
            title={notice.summary}
            data-testid="tab-issue-notice-summary"
          >
            {notice.summary}
          </span>
          {notice.hint && (
            <span
              className="text-text-theme-secondary"
              data-testid="tab-issue-notice-hint"
            >
              {!remedy && ' \u2014 '}
              <HintText
                hint={
                  remedy
                    ? notice.hint.charAt(0).toUpperCase() + notice.hint.slice(1)
                    : notice.hint
                }
                target={notice.hintTarget}
              />
            </span>
          )}
        </span>
      </p>
      <button
        type="button"
        onClick={onShowAll}
        className={`text-text-theme-primary hover:border-border-theme-strong hover:bg-surface-raised focus-visible:ring-accent rounded-control inline-flex min-h-11 shrink-0 items-center border border-transparent bg-transparent !px-2 text-sm font-normal underline underline-offset-2 transition-colors focus-visible:ring-2 focus-visible:outline-none ${remedy ? 'max-sm:hidden' : ''}`}
      >
        Show All Issues
      </button>
    </section>
  );
}
