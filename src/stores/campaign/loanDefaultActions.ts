/** Defaulting on an overdue loan, in a save of its own like a unit sale. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import {
  campaignAfterDefault,
  companyPledge,
  handOverRefusal,
  loanDefaultRefusal,
  type IHandOver,
  type IPledge,
} from '@/lib/campaign/finances/loanDefault';
import { rosterWithoutUnit } from '@/lib/campaign/personnel/pilotSeats';
import { formatCBills } from '@/types/campaign/Money';

import type { ICommandActionResult } from './campaignCommandActions';

import { logAction } from './campaignActionLog';
import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** What the open company could hand over now. */
export function pledgeNow(campaign: ICampaignWithCommand): IPledge {
  const { dayAdvanceInFlight, pendingBattleOutcomes } =
    getCampaignStore().getState();
  const roster = useCampaignRosterStore.getState();
  return companyPledge(
    campaign,
    roster.campaignId === campaign.id ? roster.units : [],
    {
      dayAdvanceInFlight,
      deployedUnitIds: roster.getActiveMission()?.deployedUnitIds ?? [],
      battlePending: pendingBattleOutcomes.length > 0,
    },
  );
}

/** Every unit and part by name, for the confirmation and the log. */
export function handOverNames(
  pledge: IPledge,
  { unitIds, parts }: IHandOver,
): readonly string[] {
  return [
    ...unitIds.map(
      (id) => pledge.units.find((one) => one.unitId === id)?.unitName ?? id,
    ),
    ...parts.map(
      ({ partId, quantity }) =>
        `${quantity} × ${pledge.parts.find((one) => one.partId === partId)?.partName ?? partId}`,
    ),
  ];
}

/**
 * Hand over `choice` for the loan or, without one, refuse the collateral. The
 * loan is asked about again after the save before it, and a loan already closed
 * is refused, so a second click or a second device changes nothing.
 */
export async function defaultOnLoan(
  loanId: string,
  choice?: IHandOver,
): Promise<ICommandActionResult> {
  const refusalNow = (): string | undefined => {
    const { campaign, dayAdvanceInFlight } = getCampaignStore().getState();
    if (!campaign) return 'No campaign loaded';
    const refusal = loanDefaultRefusal(campaign, loanId, dayAdvanceInFlight);
    const loan = (campaign as ICampaignWithCommand).loans?.find(
      ({ id }) => id === loanId,
    );
    if (refusal || !loan || !choice) return refusal;
    return handOverRefusal(campaign, loan, pledgeNow(campaign), choice);
  };
  const reason = refusalNow() ?? (await saveBeforeTrade()) ?? refusalNow();
  const { campaign, commitRosterChange } = getCampaignStore().getState();
  if (reason || !campaign) return { applied: false, reason };
  const names = choice && handOverNames(pledgeNow(campaign), choice);
  const { principal = 0 } =
    (campaign as ICampaignWithCommand).loans?.find(({ id }) => id === loanId) ??
    {};
  const done = await commitRosterChange(
    campaign,
    (roster) =>
      (choice?.unitIds ?? []).reduce<typeof roster | undefined>(
        (left, unitId) => left && rosterWithoutUnit(left, unitId),
        roster,
      ),
    campaignAfterDefault(campaign, loanId, choice),
  );
  if (!done.committed)
    return {
      applied: false,
      reason: done.reason ?? 'The campaign could not be saved.',
    };
  logAction({
    campaign,
    id: `act-loan-default-${loanId}`,
    category: 'finances',
    message: `Defaulted on a loan of ${formatCBills(principal)}: ${names ? `handed over ${names.join(', ')}` : 'collateral refused'}`,
    payload: {
      event: 'day-event',
      dayEventType: 'loan-default',
      severity: 'warning',
    },
  });
  return { applied: true };
}
