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
      'The records cannot show how much of a pilot’s experience came from these battles.',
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
    if (last.lifetime + next.from - last.from === next.lifetime)
      return [...kept, { ...last, to: next.to }];
    kept.push({ ...last, to: next.from });
  }
  return [...kept, next];
}

export function reclaimablePilotXp(
  xp: number,
  total: number,
  credited: number,
  retained: number,
  saved?: ICampaignBattleSave['pilots'][number],
  payments: readonly ICampaignXpPayment[] = [],
): number {
  if (!xp || credited <= retained) return 0;
  const spent = total - xp;
  let remaining = credited;
  let reclaim = 0;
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
    const { from, to, lifetime } = payment;
    if (from >= credited) continue;
    if (
      Math.min(to, credited) !== remaining ||
      lifetime + remaining - from > latest
    )
      throw new UncertainPilotCredit();
    latest = lifetime;
    // Translate the unspent lifetime suffix into campaign coordinates.
    const start = Math.max(from, retained, from + spent - lifetime);
    reclaim += Math.max(0, remaining - start);
    remaining = from;
  }
  // A legacy receipt may predate the payment history. Its earliest possible
  // position follows the saved outside earnings. Its latest ends at the next
  // known payment. Use it only if both positions produce the same result.
  if (remaining > retained) {
    const outside = saved
      ? Number(saved.pilot.total_xp_earned) - (saved.credited ?? 0)
      : 0;
    const first = Math.max(0, remaining - Math.max(retained, spent - outside));
    const last = Math.min(remaining - retained, Math.max(0, latest - spent));
    if (first !== last) throw new UncertainPilotCredit();
    reclaim += first;
  }
  if (reclaim > xp) throw new UncertainPilotCredit();
  return reclaim;
}
