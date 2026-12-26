/**
 * A pilot spends the oldest experience first. An award is reversible only
 * where its campaign points are being removed AND its lifetime points are
 * still in the unspent balance. Outside awards can fall between two grants.
 */
import type { ICampaignXpPayment } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { ICampaignBattleSave } from '@/services/campaignPersistence/CampaignBattleSaves';

import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';

export class UncertainPilotCredit extends BattleCorrectionError {
  constructor() {
    super(
      'The records on the host computer don’t show how much of a pilot’s experience came from battle.',
    );
  }
}

/** A corrected tally replaces its old suffix. Contiguous payments share a
 * single entry until another source adds to the pilot's lifetime total. */
export function appendPilotPayment(
  prior: readonly ICampaignXpPayment[] = [],
  next: ICampaignXpPayment,
): readonly ICampaignXpPayment[] {
  const kept = prior.filter((p) => p.from < next.from);
  const last = kept.at(-1);
  if (last && last.to >= next.from) {
    kept.pop();
    if (
      last.reversal === next.reversal &&
      last.lifetime + next.from - last.from === next.lifetime
    )
      return [...kept, { ...last, to: next.to }];
    kept.push({ ...last, to: next.from });
  }
  return [...kept, next];
}

export interface IXpRange {
  readonly from: number;
  readonly to: number;
}

export interface IPilotXpReversal {
  readonly revision: number;
  /** Descending ranges, in the pilot's lifetime tally just before the debit. */
  readonly ranges: readonly IXpRange[];
}

export function reversedXp(ranges: readonly IXpRange[]): number {
  return ranges.reduce((sum, { from, to }) => sum + to - from, 0);
}

/** Reapply only later removals. An earlier campaign can shift this payment
 * left, but no one else may have removed any of its still credited points. */
function currentLifetime(
  payment: ICampaignXpPayment,
  length: number,
  history: readonly IPilotXpReversal[],
): number {
  let { lifetime } = payment;
  const revision = payment.reversal ?? 0;
  if (revision !== 0 && !history.some((event) => event.revision === revision))
    throw new UncertainPilotCredit();
  for (const event of history) {
    if (event.revision <= revision) continue;
    for (const { from, to } of event.ranges) {
      if (to <= lifetime) lifetime -= to - from;
      else if (from < lifetime + length) throw new UncertainPilotCredit();
    }
  }
  return lifetime;
}

export function planPilotXpReversal(
  xp: number,
  total: number,
  credited: number,
  retained: number,
  saved?: ICampaignBattleSave['pilots'][number],
  payments: readonly ICampaignXpPayment[] = [],
  history: readonly IPilotXpReversal[] = [],
): readonly IXpRange[] {
  if (!xp || credited <= retained) return [];
  const spent = total - xp;
  let remaining = credited;
  const ranges: IXpRange[] = [];
  let latest = total;
  if (!Array.isArray(payments)) throw new UncertainPilotCredit();
  for (let i = payments.length - 1; i >= 0 && remaining > retained; i--) {
    const payment = payments[i];
    const prior = payments[i - 1];
    if (
      !payment ||
      ![payment.from, payment.to, payment.lifetime].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      ) ||
      payment.to <= payment.from ||
      (i > 0 && prior?.to !== payment.from)
    )
      throw new UncertainPilotCredit();
    const { from, to } = payment;
    if (from >= credited) continue;
    const lifetime = currentLifetime(payment, remaining - from, history);
    if (
      Math.min(to, credited) !== remaining ||
      lifetime + remaining - from > latest
    )
      throw new UncertainPilotCredit();
    latest = lifetime;
    // Translate the unspent lifetime suffix into campaign coordinates.
    const start = Math.max(from, retained, from + spent - lifetime);
    if (start < remaining)
      ranges.push({
        from: lifetime + start - from,
        to: lifetime + remaining - from,
      });
    remaining = from;
  }
  // A legacy receipt may predate the payment history. Its earliest possible
  // position follows the saved outside earnings. Its latest ends at the next
  // known payment. Use it only if both positions produce the same result.
  if (remaining > retained) {
    // Outside XP in a save can predate the payment only when that
    // payment was still outstanding. Otherwise either order is possible.
    const outside =
      saved && (saved.credited ?? 0) <= retained
        ? Number(saved.pilot.total_xp_earned) - (saved.credited ?? 0)
        : 0;
    const first = Math.max(0, remaining - Math.max(retained, spent - outside));
    const last = Math.min(remaining - retained, Math.max(0, latest - spent));
    if (first !== last) throw new UncertainPilotCredit();
    // Legacy credits predate tracked payments. Remove their unspent
    // portion before any tracked grant, shifting each later grant equally.
    if (first) ranges.push({ from: spent, to: spent + first });
  }
  if (reversedXp(ranges) > xp) throw new UncertainPilotCredit();
  return ranges;
}
