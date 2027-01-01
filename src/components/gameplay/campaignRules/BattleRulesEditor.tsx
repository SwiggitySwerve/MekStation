/**
 * Controlled editor for a campaign's battle-rule draft. It emits drafts only;
 * the parent owns validation on save, cancel and publishing. It renders no
 * form, so it can live inside the parent's campaign form.
 */
import {
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { Button, Notice } from '@/components/ui';

import { BattleRulePresetPanel } from './BattleRulePresetPanel';
import { ConfirmStrip } from './ConfirmStrip';
import { RuleChoiceField } from './RuleChoiceField';
import {
  draftOf,
  formatBaseName,
  formatChangeCount,
  formatRuleValue,
  issueRuleKey,
  reviewDraft,
  ruleDefinition,
  ruleKeys,
  type HouseRuleChoice,
  type HouseRuleKey,
} from './ruleDisplay';

export interface IBattleRulesEditorProps {
  readonly value: HouseRulesDraft;
  readonly onChange: (next: HouseRulesDraft) => void;
  readonly disabled?: boolean;
  /**
   * The step that ends a draft of saved rules, right after the choices. The
   * editor is then headed Draft Rules, and whoever passes this says which
   * battles a change reaches.
   */
  readonly finish?: ReactNode;
}

export function BattleRulesEditor({
  value,
  onChange,
  disabled = false,
  finish,
}: IBattleRulesEditorProps): ReactElement {
  const id = useId();
  const [status, setStatus] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resetAllRef = useRef<HTMLButtonElement>(null);
  const defaultRadios = useRef<
    Partial<Record<HouseRuleKey, HTMLInputElement | null>>
  >({});

  const draft = draftOf(value);
  const overrides: Readonly<Record<string, unknown>> = draft.overrides;
  const review = reviewDraft(draft);
  const errors = review.ok ? [] : review.errors;
  const invalidKeys = new Set(errors.map(issueRuleKey).filter(Boolean));
  const changedKeys = new Set(
    review.ok ? review.review.changes.map((c) => c.key) : [],
  );
  const overrideCount = Object.keys(overrides).length;
  const baseName = formatBaseName(draft.baseId, draft.baseVersion);

  const emit = (nextOverrides: Record<string, unknown>) =>
    onChange({
      baseId: draft.baseId,
      baseVersion: draft.baseVersion,
      overrides: nextOverrides as HouseRulesDraft['overrides'],
    });

  const select = (key: HouseRuleKey, choice: HouseRuleChoice) => {
    const { [key]: _previous, ...rest } = overrides;
    // Choosing the pinned default means inherit, so the override is omitted.
    emit(
      choice === ruleDefinition(key).defaultValue
        ? rest
        : { ...rest, [key]: choice },
    );
  };

  const reset = (key: HouseRuleKey) => {
    const definition = ruleDefinition(key);
    select(key, definition.defaultValue);
    defaultRadios.current[key]?.focus();
    setStatus(
      `${definition.label} reset to ${formatRuleValue(definition.defaultValue)}.`,
    );
  };

  const resetAll = () => {
    emit({});
    setConfirmingReset(false);
    headingRef.current?.focus();
    setStatus(`All choices reset to ${baseName} defaults.`);
  };

  const cancelResetAll = () => {
    setConfirmingReset(false);
    resetAllRef.current?.focus();
  };

  return (
    <section
      aria-labelledby={`${id}-heading`}
      data-testid="battle-rules-editor"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3
          ref={headingRef}
          id={`${id}-heading`}
          tabIndex={-1}
          className="text-text-theme-primary focus-visible:ring-text-theme-primary rounded-tag text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
        >
          {finish ? 'Draft Rules' : 'Battle Rules'}
        </h3>
        <p id={`${id}-count`} className="text-text-theme-muted text-xs">
          {baseName} ·{' '}
          <span className="text-text-theme-secondary font-normal">
            {review.ok
              ? formatChangeCount(review.review.changes.length)
              : 'Needs correction'}
          </span>
        </p>
      </div>
      {!finish && (
        <p className="text-text-theme-muted mt-1 text-xs">
          Changes apply to battles launched after you save the campaign. Battles
          already started keep their recorded rules.
        </p>
      )}

      {errors.length > 0 && (
        <Notice className="mt-3">
          <p className="font-normal">
            These battle rules need correction before saving.
          </p>
          <ul className="mt-1 list-disc pl-4">
            {errors.map((issue) => {
              const key = issueRuleKey(issue);
              return (
                <li key={`${issue.field}:${issue.message}`}>
                  {key
                    ? ruleDefinition(key).label
                    : `“${issue.field.replace(/^overrides\./, '')}”`}
                  : {issue.message}
                </li>
              );
            })}
          </ul>
        </Notice>
      )}

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {ruleKeys.map((key) => (
          <RuleChoiceField
            key={key}
            ruleKey={key}
            override={
              Object.hasOwn(overrides, key)
                ? { value: overrides[key] }
                : undefined
            }
            changed={changedKeys.has(key)}
            invalid={invalidKeys.has(key)}
            disabled={disabled}
            defaultRadioRef={(element) => {
              defaultRadios.current[key] = element;
            }}
            onSelect={select}
            onReset={reset}
          />
        ))}
      </div>

      {finish && <div className="mt-3 space-y-3">{finish}</div>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          ref={resetAllRef}
          type="button"
          disabled={disabled || overrideCount === 0}
          // The count above says there is nothing to reset.
          aria-describedby={overrideCount === 0 ? `${id}-count` : undefined}
          onClick={() => setConfirmingReset(true)}
        >
          Reset All Choices
        </Button>
      </div>
      {confirmingReset && (
        <ConfirmStrip
          title="Reset All Choices?"
          confirmLabel="Reset All"
          cancelLabel="Keep Changes"
          danger
          disabled={disabled}
          onConfirm={resetAll}
          onCancel={cancelResetAll}
        >
          <p>
            {overrideCount === 1
              ? '1 change returns'
              : `${overrideCount} changes return`}{' '}
            to {baseName} defaults in this draft.
          </p>
        </ConfirmStrip>
      )}

      <BattleRulePresetPanel
        value={draft}
        draftValid={review.ok}
        disabled={disabled}
        onApply={onChange}
        announce={setStatus}
      />

      <p
        role="status"
        aria-live="polite"
        className="text-text-theme-secondary mt-3 min-h-[1.25rem] text-xs"
      >
        {status}
      </p>
    </section>
  );
}
