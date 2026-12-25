import React, { useState } from 'react';

import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';

import { Button, Dialog, Input } from '@/components/ui';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  type IHandOver,
  type IPledge,
  type IPledgeUnit,
} from '@/lib/campaign/finances/loanDefault';
import { formatCBills } from '@/types/campaign/Money';

export interface LoanDefaultDialogProps {
  readonly loan: ICampaignLoan;
  readonly pledge: IPledge;
  /**
   * The company's reputation now and after either way out. The open loan costs
   * some already, and that ends with it.
   */
  readonly reputation: {
    readonly now: number;
    readonly refused: number;
    readonly handedOver: number;
  };
  readonly valueOf: (choice: IHandOver) => number;
  /** Why the lender does not take this. */
  readonly refusalOf: (choice: IHandOver) => string | undefined;
  readonly namesOf: (choice: IHandOver) => readonly string[];
  readonly busy: boolean;
  readonly onHandOver: (choice: IHandOver) => void;
  readonly onRefuse: () => void;
  readonly onClose: () => void;
}

const canTake = ({ blocked }: IPledgeUnit): boolean => !blocked;

const REFUSING = 'Refusing counts like a broken contract.';

/** Choose what the lender gets, or refuse; either is asked about once more. */
export function LoanDefaultDialog({
  loan,
  pledge,
  reputation,
  valueOf,
  refusalOf,
  namesOf,
  busy,
  onHandOver,
  onRefuse,
  onClose,
}: LoanDefaultDialogProps): React.ReactElement {
  const [unitIds, setUnitIds] = useState<readonly string[]>([]);
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const [asking, setAsking] = useState<'hand-over' | 'refuse' | null>(null);

  const collateral = loan.collateral ?? 0;
  const choice: IHandOver = {
    unitIds,
    parts: Object.entries(counts)
      .filter(([, quantity]) => quantity > 0)
      .map(([partId, quantity]) => ({ partId, quantity })),
  };
  const why = collateral > 0 ? refusalOf(choice) : undefined;
  const reputations = (
    <dl
      className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1"
      data-testid="loan-default-reputation"
    >
      {[
        ['Reputation Now', reputation.now] as const,
        ...(collateral > 0
          ? [['After Handing Over', reputation.handedOver] as const]
          : []),
        ['After Refusing', reputation.refused] as const,
      ].map(([label, score]) => (
        <React.Fragment key={label}>
          <dt className="text-text-theme-secondary">{label}</dt>
          <dd className="text-text-theme-primary text-right font-semibold tabular-nums">
            {String(score).replace('-', '−')}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );

  const chooseAll = (): void => {
    setUnitIds(pledge.units.filter(canTake).map(({ unitId }) => unitId));
    setCounts(
      Object.fromEntries(
        pledge.parts.map(({ partId, forSale }) => [partId, forSale]),
      ),
    );
  };

  const question = (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
        Back
      </Button>
      <Button
        variant="danger-confirm"
        disabled={busy}
        onClick={() => (asking === 'refuse' ? onRefuse() : onHandOver(choice))}
        data-testid="loan-default-confirm"
      >
        {asking === 'refuse' ? 'Refuse and Default' : 'Hand Over and Default'}
      </Button>
    </>
  );
  const choices = (
    <>
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button
        variant="danger"
        onClick={() => setAsking('refuse')}
        data-testid="loan-default-refuse"
      >
        Refuse…
      </Button>
      {collateral > 0 && (
        <Button
          variant="danger"
          disabled={why !== undefined}
          aria-describedby={why ? 'loan-default-why' : undefined}
          onClick={() => setAsking('hand-over')}
          data-testid="loan-default-hand-over"
        >
          Hand Over…
        </Button>
      )}
    </>
  );

  return (
    <Dialog
      isOpen
      onClose={onClose}
      preventClose={busy}
      title={`Default on the ${formatCBills(loan.principal)} Loan`}
      className="w-full max-w-lg"
      data-testid="loan-default"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          {asking ? question : choices}
        </div>
      }
    >
      {asking === 'refuse' ? (
        <div className="text-text-theme-secondary space-y-3 text-sm">
          <p>
            You hand over nothing, and the {formatCBills(loan.remainingBalance)}{' '}
            still owed are gone. {REFUSING}
          </p>
          {reputations}
          <p>This cannot be undone.</p>
        </div>
      ) : asking === 'hand-over' ? (
        <div className="text-text-theme-secondary space-y-2 text-sm">
          <p>
            The lender takes these, worth {formatCBills(valueOf(choice))}, and
            the {formatCBills(loan.remainingBalance)} still owed are gone:
          </p>
          <ul
            className="text-text-theme-primary list-disc pl-5"
            data-testid="loan-default-list"
          >
            {namesOf(choice).map((name, index) => (
              <li key={`${name}-${index}`}>{name}</li>
            ))}
          </ul>
          {unitIds.length > 0 && (
            <p>
              Crews stay with the company without a unit. The units leave their
              lances, and their open repairs end. Parts on order still arrive.
            </p>
          )}
          <p>This cannot be undone.</p>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-text-theme-secondary">
            {collateral > 0
              ? `Hand over units and parts worth the collateral, or everything you have if that is less. ${REFUSING}`
              : `This loan pledges nothing, so there is nothing to hand over. ${REFUSING}`}
          </p>
          {reputations}
          {collateral > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  className="text-text-theme-primary font-semibold"
                  data-testid="loan-default-chosen"
                >
                  Chosen: {formatCBills(valueOf(choice))} of{' '}
                  {formatCBills(collateral)}
                </p>
                <Button size="sm" onClick={chooseAll}>
                  Choose All
                </Button>
              </div>
              {why && (
                <p id="loan-default-why" className="text-text-theme-secondary">
                  {why}
                </p>
              )}
              <fieldset className="space-y-1">
                <legend className="text-text-theme-primary font-semibold">
                  Units
                </legend>
                {pledge.units.map((unit) => (
                  <Checkbox
                    key={unit.unitId}
                    label={`${unit.unitName} (${unit.value > 0 ? formatCBills(unit.value) : 'no known price'})`}
                    description={unit.blocked}
                    disabled={!canTake(unit)}
                    checked={unitIds.includes(unit.unitId)}
                    onChange={(checked) =>
                      setUnitIds((now) =>
                        checked
                          ? [...now, unit.unitId]
                          : now.filter((id) => id !== unit.unitId),
                      )
                    }
                  />
                ))}
              </fieldset>
              {pledge.parts.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="text-text-theme-primary font-semibold">
                    Parts in Stores
                  </legend>
                  {pledge.parts.map(({ partId, partName, forSale }) => (
                    <Input
                      key={partId}
                      label={`${partName} (up to ${forSale})`}
                      type="number"
                      min="0"
                      max={forSale}
                      value={String(counts[partId] ?? 0)}
                      onChange={(event) => {
                        const quantity = Math.max(
                          0,
                          Math.min(
                            forSale,
                            Math.floor(Number(event.target.value) || 0),
                          ),
                        );
                        setCounts((now) => ({ ...now, [partId]: quantity }));
                      }}
                    />
                  ))}
                </fieldset>
              )}
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
