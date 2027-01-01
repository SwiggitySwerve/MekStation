/**
 * Bargains over one contract offer. Moves are tried here and only saved with
 * Agree to Terms; haggling is one saved attempt.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { MaybePromise } from '@/stores/campaign/useCampaignStore.types';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { Button, Dialog, IconButton, Notice } from '@/components/ui';
import {
  contractFieldsFromTerms,
  describeTerm,
  exceptionRefusal,
  haggleRefusal,
  isTermLocked,
  moveTerm,
  stepsInHand,
  stepsToBetter,
} from '@/lib/campaign/contracts/contractTerms';
import { useCompanyReputation } from '@/lib/campaign/hooks/useCompanyReputation';
import { contractPayTotals } from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import {
  agreeContractTerms,
  askOfferException,
  companyNegotiator,
  haggleOverOffer,
} from '@/stores/campaign/contractNegotiationActions';
import {
  CONTRACT_TERMS,
  type ContractTerm,
  type IContractHaggle,
  type IContractTerms,
} from '@/types/campaign/contracts/contractTerms';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { OfferJourney } from './OfferJourney';

const TERM: Record<
  ContractTerm,
  { readonly label: string; readonly help: string }
> = {
  pay: { label: 'Pay', help: 'The share of the full pay you receive.' },
  support: {
    label: 'Repair Support',
    help: 'The share the employer pays of parts your repairs need. On the best terms it also pays part of the price of units lost beyond repair.',
  },
  transport: {
    label: 'Transport',
    help: 'The share the employer pays of a journey to the contract.',
  },
  salvage: {
    label: 'Salvage',
    help: 'Your share of the wrecks. In cash, the employer keeps the wrecks and pays you.',
  },
  command: {
    label: 'Command Rights',
    help: 'Decides which offered battles count as lost when you refuse them: all under Integrated, about one in three under House and Liaison, and under Independent all until you are ahead.',
  },
};

function haggleResult({
  kind,
  negotiator,
  margin,
  moved,
}: IContractHaggle): string {
  if (margin === 0 || moved.length === 0)
    return `${negotiator} ${kind === 'exception' ? 'asked for an exception' : 'haggled'} and the offer stands.`;
  const names = [...new Set(moved)].map((term) => TERM[term].label).join(', ');
  if (kind === 'exception')
    return margin > 0
      ? `${negotiator} won an exception. Now open to bargaining: ${names}.`
      : `${negotiator} asked for an exception and the employer made more terms non-negotiable: ${names}.`;
  return margin > 0
    ? `${negotiator} haggled and won better terms: ${names}.`
    : `${negotiator} haggled and the employer cut its offer: ${names}.`;
}

export function NegotiateDialog({
  campaignId,
  campaign,
  offer,
  terms,
  isSaving = false,
  saveRefusal,
  onChoose,
  onClose,
}: {
  readonly campaignId: string;
  /** For the cost of the journey, where the offer pays for one. */
  readonly campaign?: ICampaign;
  readonly offer: IContract;
  readonly terms: IContractTerms;
  /** A choice waits for its save, and no other can be made. */
  readonly isSaving?: boolean;
  /** Why the last choice was not saved. */
  readonly saveRefusal?: string;
  /** Makes one choice about the offer, and says whether it was saved. */
  readonly onChoose: (
    choose: () => MaybePromise<ICommandActionResult>,
  ) => Promise<boolean>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [steps, setSteps] = useState(terms.agreed);
  const [refusal, setRefusal] = useState<string>();
  const negotiator = companyNegotiator(campaignId);
  const reputation = useCompanyReputation();
  const free = reputation?.freeRaises ?? 0;
  const { inHand, freeOn } = stepsInHand(terms, steps, free);
  const noHaggle = haggleRefusal({ ...terms, agreed: steps }, negotiator);
  const noException = exceptionRefusal({ ...terms, agreed: steps }, negotiator);
  const agreed = useMemo<IContract>(
    () => ({
      ...offer,
      ...contractFieldsFromTerms({ ...terms, agreed: steps }),
    }),
    [offer, terms, steps],
  );

  const move = (term: ContractTerm, direction: 1 | -1): void => {
    const next = moveTerm(terms, steps, term, direction, free);
    if (typeof next === 'string') setRefusal(next);
    else {
      setRefusal(undefined);
      setSteps(next);
    }
  };
  // The dialog's buttons would cover a new answer. An old one can wait below.
  const about = useRef<HTMLParagraphElement>(null);
  const answered = useRef(terms.haggle);
  useEffect(() => {
    if (terms.haggle && terms.haggle !== answered.current)
      about.current?.scrollIntoView?.({ block: 'nearest' });
    answered.current = terms.haggle;
  }, [terms.haggle]);
  const save = (
    choose: () => MaybePromise<ICommandActionResult>,
  ): Promise<boolean> => {
    setRefusal(undefined);
    return onChoose(choose);
  };
  const agree = async (): Promise<void> => {
    if (await save(() => agreeContractTerms(offer.id, steps))) onClose();
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      preventClose={isSaving}
      title="Negotiate Terms"
      subtitle={offer.name}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void agree()}
            isLoading={isSaving}
          >
            Agree to Terms
          </Button>
        </>
      }
    >
      <p className="text-text-theme-secondary text-sm">
        Give up steps on one or two terms, four steps in all, to raise another.
        Each raise costs two steps, and the employer agrees to two raises.
      </p>
      {reputation?.counts && (
        <p
          className="text-text-theme-primary mt-2 text-sm"
          data-testid="reputation-raises"
        >
          {free > 0
            ? `Your reputation of ${reputation.score} pays for ${
                free === 1
                  ? 'one more raise'
                  : 'two more raises, each on another term'
              }. ${plural(free - freeOn.length, 'free raise')} left.`
            : `Your reputation of ${reputation.score} pays for no raise. It has to be above 0.`}
        </p>
      )}
      <ul className="divide-edge-box mt-3 divide-y">
        {CONTRACT_TERMS.map((term) => {
          const { label, help } = TERM[term];
          const now = describeTerm(term, steps[term], terms);
          const before = describeTerm(term, terms.offered[term], terms);
          const locked = isTermLocked(terms, term);
          const better = locked ? undefined : stepsToBetter(term, steps[term]);
          return (
            <li
              key={term}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <div className="min-w-0">
                <p className="text-text-theme-primary font-normal">{label}</p>
                <p className="text-text-theme-secondary text-xs">
                  {term === 'transport' && terms.journeyPay !== undefined
                    ? `The share of ${new Money(terms.journeyPay).format()} the employer pays when you sign, whatever the journey costs.`
                    : help}
                </p>
                {locked && (
                  <p className="text-text-theme-primary text-xs font-semibold">
                    Non-Negotiable
                  </p>
                )}
                {freeOn.includes(term) && (
                  <p className="text-text-theme-primary text-xs font-semibold">
                    One Raise Free From Reputation
                  </p>
                )}
                {better !== undefined && better > 1 && (
                  <p className="text-text-theme-secondary text-xs">
                    Improves after {better} raises.
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <IconButton
                  icon="remove"
                  label={`Lower ${label}`}
                  disabled={locked || isSaving}
                  className="disabled:opacity-40"
                  onClick={() => move(term, -1)}
                />
                <span className="w-32 text-center text-sm">
                  <span
                    className="text-text-theme-primary block font-semibold"
                    data-testid={`term-${term}`}
                  >
                    {now}
                  </span>
                  {now !== before && (
                    <span className="text-text-theme-secondary block text-xs">
                      Offered {before}
                    </span>
                  )}
                </span>
                <IconButton
                  icon="add"
                  label={`Raise ${label}`}
                  disabled={locked || isSaving}
                  className="disabled:opacity-40"
                  onClick={() => move(term, 1)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
        <span className="text-text-theme-secondary">
          Steps in hand:{' '}
          <strong className="text-text-theme-primary">{inHand}</strong>
        </span>
        <span className="text-text-theme-secondary">
          Base pay:{' '}
          <strong className="text-text-theme-primary">
            {agreed.paymentTerms.basePayment.format()}
          </strong>
        </span>
        {contractPayTotals(agreed).map(({ label, value }) => (
          <span key={label} className="text-text-theme-secondary">
            {label}:{' '}
            <strong className="text-text-theme-primary">{value}</strong>
          </span>
        ))}
      </div>
      {campaign && <OfferJourney campaign={campaign} offer={agreed} />}
      <Notice className="mt-2">{refusal ?? saveRefusal}</Notice>
      <div className="border-edge-box mt-4 border-t pt-3">
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={isSaving || noHaggle !== undefined}
            aria-describedby="haggle-about"
            onClick={() => void save(() => haggleOverOffer(offer.id))}
          >
            Haggle Over the Offer
          </Button>
          {!!terms.locked?.length && (
            <Button
              disabled={isSaving || noException !== undefined}
              aria-describedby="haggle-about"
              onClick={() => void save(() => askOfferException(offer.id))}
            >
              Ask for an Exception
            </Button>
          )}
        </div>
        <p
          ref={about}
          id="haggle-about"
          role="status"
          className="text-text-theme-secondary mt-2 text-sm"
        >
          {terms.haggle
            ? haggleResult(terms.haggle)
            : ((terms.locked?.length ? noException : noHaggle) ??
              `${negotiator?.pilotName} gets one try. Haggling can improve the offer or make it worse${
                terms.locked?.length
                  ? ', and an exception can free a non-negotiable term or lock another'
                  : ''
              }. The result is saved at once.`)}
        </p>
      </div>
    </Dialog>
  );
}
