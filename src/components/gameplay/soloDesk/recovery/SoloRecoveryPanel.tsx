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
import { Disclosure } from '@/components/ui/Disclosure';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

import { SoloOrderResults } from './SoloOrderResults';
import {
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
  const [showEarlier, setShowEarlier] = useState(false);
  const quotes = desk.recovery ?? [];
  // A refreshed desk can drop or requote an order; never keep a stale one.
  const selected = quotes.find((quote) => quote.id === choice);
  const hasOrders = quotes.length > 0;
  // What happened during the days of each order, kept on its receipt.
  const orders = desk.transactions.filter((row) =>
    row.id.startsWith('solo-recovery-'),
  );
  const latest = orders.at(-1);
  const last = latest?.notes ? latest : undefined;
  const earlier = orders
    .slice(0, -1)
    .filter((row) => row.notes)
    .reverse();
  const hasResults = Boolean(last) || earlier.length > 0;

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
  if (!hasOrders && outcome?.kind !== 'done' && !hasResults) return null;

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
      ? `${outcome.title} complete. Date ${formatCampaignDate(desk.currentDate)} · balance ${formatCBills(desk.balance)}.`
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
      {hasResults && (
        <div className="mt-3 space-y-2 text-sm" data-testid="recovery-results">
          {last && (
            <>
              <h3 className="text-text-theme-muted text-xs font-semibold tracking-wide uppercase">
                Last Order Results
              </h3>
              <SoloOrderResults order={last} />
            </>
          )}
          {earlier.length > 0 && (
            <Disclosure
              title={`Earlier Order Results (${earlier.length})`}
              open={showEarlier}
              onOpenChange={setShowEarlier}
            >
              {/* A long campaign has hundreds: drawn only when looked at. */}
              {showEarlier && (
                <ol className="max-h-96 space-y-2 overflow-auto">
                  {earlier.map((order) => (
                    <li key={order.id}>
                      <SoloOrderResults order={order} />
                    </li>
                  ))}
                </ol>
              )}
            </Disclosure>
          )}
        </div>
      )}
    </CampaignPanel>
  );
}
