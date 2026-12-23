import type { IContract } from '@/types/campaign/Mission';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { planInstallments } from '@/lib/campaign/contracts/contractCompletion';
import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import { Money } from '@/types/campaign/Money';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';

export function formatContractSalvageShare(salvagePercent: number): string {
  if (salvagePercent <= 0) {
    return 'None';
  }

  return `${Math.round(salvagePercent)}%`;
}

const MORALE_LABEL: Readonly<Record<AtBMoraleLevel, string>> = {
  [AtBMoraleLevel.ROUTED]: 'Routed',
  [AtBMoraleLevel.CRITICAL]: 'Critical',
  [AtBMoraleLevel.WEAKENED]: 'Weakened',
  [AtBMoraleLevel.STALEMATE]: 'Stalemate',
  [AtBMoraleLevel.ADVANCING]: 'Advancing',
  [AtBMoraleLevel.DOMINATING]: 'Dominating',
  [AtBMoraleLevel.OVERWHELMING]: 'Overwhelming',
};

/** What a contract that runs to its end date has done so far, for its card. */
export function contractProgress(
  contract: IContract,
): readonly { readonly label: string; readonly value: string }[] {
  const { lifecycle } = contract;
  if (!lifecycle || !hasContractLifecycleRule(contract, 'stagedCompletion'))
    return [];
  const count = (result: string) =>
    lifecycle.results.filter((one) => one.result === result).length;
  const { settlement, installments } = lifecycle;
  const next = planInstallments(contract).find(
    ({ number, dueOn }) =>
      number > installments.paidThrough &&
      new Date(dueOn) < new Date(contract.endDate ?? ''),
  );
  return [
    {
      label: 'Battles Won and Lost',
      value: `${count('victory')} / ${count('defeat')}`,
    },
    {
      label: 'Enemy Morale',
      value: MORALE_LABEL[contract.moraleLevel ?? AtBMoraleLevel.STALEMATE],
    },
    {
      label: 'Paid So Far',
      value: Money.fromCents(
        installments.creditedCents + (settlement?.paidCents ?? 0),
      ).format(),
    },
    ...(settlement
      ? []
      : [
          {
            label: 'Next Payment',
            value: next
              ? `${Money.fromCents(next.amountCents).format()} on ${formatCampaignDate(new Date(next.dueOn))}`
              : 'The rest, when the contract ends',
          },
        ]),
  ];
}
