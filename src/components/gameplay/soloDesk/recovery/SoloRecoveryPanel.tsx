/**
 * Optional "Between Missions" orders on the solo desk. The player picks one
 * server quote, reviews it and confirms it; only the quote id leaves this
 * panel. Skipping it never blocks deployment, and a choice the fresh desk no
 * longer offers is dropped instead of being sent.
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

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Notice, Select } from '@/components/ui';
import { formatCBills } from '@/types/campaign/Money';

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

export function SoloRecoveryPanel({
  desk,
  busy,
  onRecover,
}: ISoloRecoveryPanelProps): ReactElement | null {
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
  // What happened during the days of the latest order, kept on its receipt.
  const last = desk.transactions
    .filter((row) => row.id.startsWith('solo-recovery-'))
    .at(-1);

  useEffect(() => {
    if (choice && !selected) setChoice('');
  }, [choice, selected]);
  useEffect(() => {
    if (outcome?.kind === 'done')
      (selectRef.current ?? statusRef.current)?.focus();
  }, [outcome, hasOrders]);

  if (desk.operation !== null) return null;
  if (desk.recoveryUnavailable)
    return <Notice tone="warning">{desk.recoveryUnavailable}</Notice>;
  if (!hasOrders && outcome?.kind !== 'done' && !last?.notes) return null;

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
      ? `${outcome.title} complete. Date ${dayOf(desk.currentDate)} · balance ${formatCBills(desk.balance)}.`
      : outcome?.kind === 'unconfirmed' && selected
        ? 'Order not confirmed. It may already be saved. Retry this order safely or reload to check the date and balance.'
        : '';

  return (
    <CampaignPanel
      title="Between Missions"
      note="Repair, reload, treat injuries or train before the next deployment. You can skip this to deploy as you are."
      data-testid="solo-recovery"
    >
      {hasOrders && (
        <form className="space-y-3" onSubmit={submit}>
          <div className="sm:max-w-md">
            <Select
              ref={selectRef}
              label="Recovery Order"
              placeholder="Choose an order…"
              value={selected?.id ?? ''}
              disabled={busy || sending}
              onChange={(event) => {
                setChoice(event.target.value);
                setOutcome(null);
              }}
              data-testid="recovery-choice"
            >
              {groupRecoveryQuotes(quotes).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.quotes.map((quote) => (
                    <option key={quote.id} value={quote.id}>
                      {recoveryOptionLabel(desk, quote)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>
          {selected && (
            <>
              <SoloRecoveryReview desk={desk} quote={selected} />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="secondary"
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
        className="text-text-theme-primary mt-3 text-sm empty:sr-only"
        data-testid="recovery-outcome"
      >
        {message}
      </p>
      {last?.notes && (
        <div className="mt-3 text-sm" data-testid="recovery-results">
          <h3 className="text-text-theme-muted text-xs font-semibold tracking-wide uppercase">
            Last Order Results
          </h3>
          <p className="text-text-theme-primary mt-1 break-words">
            {last.description}
          </p>
          <ul className="text-text-theme-secondary mt-1 list-disc space-y-0.5 pl-5 break-words">
            {last.notes.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </CampaignPanel>
  );
}
