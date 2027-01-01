/**
 * The identified saves this process is deciding now. A receipt answers a copy
 * of a stored save; until there is one, a copy waits here for the first. Next
 * can bundle the item route in several graphs, so they share one map.
 */
import type { ICampaignWrite } from '@/services/campaignPersistence/CampaignWriteReceipts';

const key = Symbol.for('mekstation.campaign.savesInFlight');
type SaveScope = typeof globalThis & { [key]?: Map<string, Promise<unknown>> };
const deciding = ((globalThis as SaveScope)[key] ??= new Map<
  string,
  Promise<unknown>
>());

/**
 * `first` is the decision under way on the same submission. Without one the
 * caller decides, and must call `settle` whatever happens. The caller has
 * checked its own sender; `first` says nothing about who may read it.
 */
export function claimCampaignSave<T>(
  campaignId: string,
  instanceId: string,
  { id, digest }: ICampaignWrite,
):
  | { readonly first: Promise<T | undefined> }
  | { readonly first?: undefined; readonly settle: (outcome?: T) => void } {
  const submission = JSON.stringify([campaignId, instanceId, id, digest]);
  const first = deciding.get(submission) as Promise<T | undefined> | undefined;
  if (first) return { first };
  let resolve: (outcome?: T) => void;
  const decision = new Promise<T | undefined>((done) => (resolve = done));
  deciding.set(submission, decision);
  return {
    settle: (outcome) => {
      if (deciding.get(submission) === decision) deciding.delete(submission);
      resolve(outcome);
    },
  };
}
