/** The activity log entry of a loan, once the campaign that has it is saved. */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';

import { activityBelongsTo } from '@/types/campaign/ActivityLog';
import { Money } from '@/types/campaign/Money';

import { logAction } from './campaignActionLog';
import { loanEntryId } from './campaignActivityEntries';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** Logs `loan` on the campaign day it was taken. The same loan has one entry. */
export function logLoan(campaign: ICampaign, loan: ICampaignLoan): void {
  const principal = new Money(loan.principal).rounded();
  logAction({
    campaign: { ...campaign, currentDate: new Date(loan.takenOnDate) },
    id: loanEntryId(loan.id),
    category: 'finances',
    message: `Loan disbursement: ${principal.format()}`,
    payload: {
      event: 'income',
      amount: principal.amount,
      currency: 'C-bills',
    },
  });
}

/** The loans in the last server copy this page had of each campaign. */
const storedLoans = new Map<string, ReadonlySet<string>>();

/**
 * Logs each loan that this copy from the server has and the one before it had
 * not. The player was told that its own save failed, but a later save or a lost
 * answer stored it. The first copy of a campaign shows only what is old.
 */
export function noteStoredLoans(stored: ICampaignWithCommand | null): void {
  if (!stored) return;
  const { id: campaignId, loans = [], coopSession } = stored;
  const before = storedLoans.get(campaignId);
  storedLoans.set(campaignId, new Set(loans.map(({ id }) => id)));
  if (!before || coopSession?.mode !== 'host') return;
  for (const loan of loans) {
    if (before.has(loan.id)) continue;
    const isLogged = getCampaignStore()
      .getState()
      .activityLog.some(
        (entry) =>
          entry.id === loanEntryId(loan.id) &&
          activityBelongsTo(entry, campaignId),
      );
    if (!isLogged) logLoan(stored, loan);
  }
}

export const forgetStoredLoans = (): void => storedLoans.clear();
