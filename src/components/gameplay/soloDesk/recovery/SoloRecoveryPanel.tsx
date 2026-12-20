/**
 * Optional "Between missions" orders on the solo desk. The player picks one
 * server quote, reviews it and confirms it; only the quote id leaves this
 * panel. Skipping it never blocks deployment, and a choice the fresh desk no
 * longer offers is dropped instead of being sent.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { Button } from '@/components/ui';
import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

import { panelClass } from '../deployment/SoloDeploymentSections';
import {
  dayOf,
  groupRecoveryQuotes,
  recoveryActionLabel,
  recoveryOptionLabel,
} from './soloRecoveryModel';
import { SoloRecoveryReview } from './SoloRecoveryReview';

export interface ISoloRecoveryPanelProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  /** Sends the quote; resolves true once the fresh desk has been shown. */
  readonly onRecover: (quoteId: string) => Promise<boolean>;
}

type Outcome =
  | { readonly kind: 'done'; readonly title: string }
  | { readonly kind: 'unconfirmed' };

const selectClass =
  'bg-surface-raised/50 hover:border-border-theme-strong text-text-theme-primary focus:border-accent min-h-[44px] w-full rounded-lg border border-[var(--field-border,var(--border-default))] px-4 py-2 transition-colors focus:outline-none disabled:opacity-60';

export function SoloRecoveryPanel({
  desk,
  busy,
  onRecover,
}: ISoloRecoveryPanelProps): ReactElement | null {
  const headingId = useId();
  const hintId = useId();
  const selectId = useId();
  const blockedId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const [choice, setChoice] = useState('');
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const quotes = desk.recovery ?? [];
  // A refreshed desk can drop or requote an order; never keep a stale one.
  const selected = quotes.find((quote) => quote.id === choice);
  const hasOrders = quotes.length > 0;

  useEffect(() => {
    if (choice && !selected) setChoice('');
  }, [choice, selected]);
  useEffect(() => {
    if (outcome?.kind === 'done')
      (selectRef.current ?? statusRef.current)?.focus();
  }, [outcome, hasOrders]);

  if (desk.operation !== null) return null;
  if (desk.recoveryUnavailable)
    return (
      <p className={panelClass} role="status">
        {desk.recoveryUnavailable}
      </p>
    );
  if (!hasOrders && outcome?.kind !== 'done') return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected || selected.blocked || busy || inFlight.current) return;
    const { id, title } = selected;
    inFlight.current = true;
    setSending(true);
    setOutcome(null);
    void onRecover(id)
      .then(
        (saved) => saved,
        () => false,
      )
      .then((saved) => {
        inFlight.current = false;
        setSending(false);
        if (saved) {
          setChoice('');
          setOutcome({ kind: 'done', title });
        } else setOutcome({ kind: 'unconfirmed' });
      });
  };

  const message =
    outcome?.kind === 'done'
      ? `${outcome.title} complete. Date ${dayOf(desk.currentDate)} · balance ${formatCostFull(desk.balance)}.`
      : outcome?.kind === 'unconfirmed' && selected
        ? 'Order not confirmed. It may already be saved. Retry this order safely or reload to check the date and balance.'
        : '';

  return (
    <section
      aria-labelledby={headingId}
      aria-describedby={hintId}
      className={`${panelClass} space-y-3`}
      data-testid="solo-recovery"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="text-text-theme-primary font-semibold">
          Between missions
        </h2>
        <p id={hintId} className="text-text-theme-secondary text-xs">
          Repair, reload, treat injuries or train before the next deployment.
          You can skip this to deploy as you are.
        </p>
      </div>
      {hasOrders && (
        <form className="space-y-3" onSubmit={submit}>
          <div className="sm:max-w-md">
            <label
              htmlFor={selectId}
              className="text-text-theme-secondary mb-1 block text-sm"
            >
              Recovery order
            </label>
            <select
              ref={selectRef}
              id={selectId}
              className={selectClass}
              value={selected?.id ?? ''}
              disabled={busy || sending}
              onChange={(event) => {
                setChoice(event.target.value);
                setOutcome(null);
              }}
              data-testid="recovery-choice"
            >
              <option value="">Choose an order…</option>
              {groupRecoveryQuotes(quotes).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.quotes.map((quote) => (
                    <option key={quote.id} value={quote.id}>
                      {recoveryOptionLabel(desk, quote)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {selected && (
            <>
              <SoloRecoveryReview desk={desk} quote={selected} />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full sm:w-auto"
                  disabled={busy || Boolean(selected.blocked)}
                  isLoading={sending}
                  aria-busy={sending || undefined}
                  aria-describedby={selected.blocked ? blockedId : undefined}
                  data-testid="confirm-recovery"
                >
                  {recoveryActionLabel(selected)}
                </Button>
                {selected.blocked && (
                  <p id={blockedId} className="text-sm text-red-400">
                    <span className="font-medium">
                      This order can&apos;t be placed.
                    </span>{' '}
                    <span>{selected.blocked}</span>
                  </p>
                )}
              </div>
            </>
          )}
        </form>
      )}
      <p
        ref={statusRef}
        tabIndex={-1}
        role="status"
        className="text-text-theme-primary text-sm empty:sr-only"
        data-testid="recovery-outcome"
      >
        {message}
      </p>
    </section>
  );
}
