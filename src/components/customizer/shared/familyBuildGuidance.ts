/**
 * Family build guidance
 *
 * Aerospace, Battle Armor, infantry and ProtoMech editors list the results of
 * their existing rule owners in the shared Build Status panel. Each family
 * helper maps a typed rule result (never its wording) to the control that
 * corrects it; this module owns the shape, the status text and the one
 * behavior that follows a correction: open the tab and focus that control.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 * @spec openspec/specs/customizer-tabs/spec.md
 */

import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import { plural } from '@/utils/formatting/plural';

import type { StatusLevel } from '../tabs/StatusItem';

import { customizerPanelId } from '../tabs/customizerTabPanel';
import { type ValidationIssue } from './ValidationSummaryRows';

/** The editor control that corrects an issue. */
export interface IFamilyBuildField {
  /** Family tab id from the family's tab registry. */
  readonly tabId: string;
  readonly tabLabel: string;
  /** Visible label of the control. */
  readonly fieldLabel: string;
  /** CSS selector of the control inside the tab. */
  readonly selector: string;
}

export interface IFamilyBuildIssue {
  readonly ruleId: string;
  readonly severity: 'error' | 'warning';
  readonly category: ValidationCategory;
  /** The rule owner's message, unchanged. */
  readonly message: string;
  readonly suggestion?: string;
  readonly field?: IFamilyBuildField;
}

export interface IFamilyBuildStatus {
  readonly errorCount: number;
  readonly warningCount: number;
  readonly status: StatusLevel;
  readonly text: string;
}

export function familyBuildStatus(
  issues: readonly IFamilyBuildIssue[],
): IFamilyBuildStatus {
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;
  return {
    errorCount,
    warningCount,
    status: errorCount ? 'error' : warningCount ? 'warning' : 'success',
    text: errorCount
      ? plural(errorCount, 'error')
      : warningCount
        ? plural(warningCount, 'warning')
        : 'OK',
  };
}

/** Rule ids are prefixed to some owner messages; the panel shows the sentence. */
const RULE_PREFIX = /^\s*\[?VAL-[A-Z0-9-]+\]?:?\s*/;

export function toFamilyValidationIssue(
  issue: IFamilyBuildIssue,
): ValidationIssue {
  const message = issue.message.replace(RULE_PREFIX, '');
  return {
    severity: issue.severity,
    error: {
      ruleId: issue.ruleId,
      ruleName: issue.category,
      category: issue.category,
      message,
      severity:
        issue.severity === 'error'
          ? UnitValidationSeverity.ERROR
          : UnitValidationSeverity.WARNING,
      suggestion: issue.suggestion,
    },
  };
}

export function familyFieldDestinationLabel(field: IFamilyBuildField): string {
  return `${field.tabLabel}: ${field.fieldLabel}`;
}

const FOCUS_ATTEMPTS = 30;

function focusable(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.isConnected &&
    !(element as HTMLInputElement).disabled
  );
}

/**
 * Focus the correcting control once its tab renders. A control that cannot
 * take focus (read-only design, phone layout) leaves focus on the tab panel,
 * so keyboard users still land in the right section.
 */
export function focusFamilyBuildField(field: IFamilyBuildField): void {
  let tries = 0;
  const attempt = (): void => {
    const control = document.querySelector(field.selector);
    if (focusable(control)) {
      control.scrollIntoView?.({ block: 'center' });
      control.focus({ preventScroll: true });
      if (document.activeElement === control) return;
    }
    if (++tries < FOCUS_ATTEMPTS) {
      window.requestAnimationFrame(attempt);
      return;
    }
    document
      .getElementById(customizerPanelId(field.tabId))
      ?.focus({ preventScroll: true });
  };
  window.requestAnimationFrame(attempt);
}
