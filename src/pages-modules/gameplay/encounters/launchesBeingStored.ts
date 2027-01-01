/**
 * The battles fought in one go whose launch is still being stored. Until the
 * server has linked such a battle its receipt counts for nothing: only this
 * page knows that the link is on its way.
 */
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';

import type { createBattleLaunchCommit } from './preBattleLaunchCommit';

type Resume = ReturnType<typeof createBattleLaunchCommit>;

interface IBattleOfCampaign {
  readonly campaignId?: string | null;
  readonly encounterId?: string | null;
}

interface IStoring extends IBattleOfCampaign {
  readonly resume: Resume;
  readonly done: Promise<boolean>;
}

const storing = new Set<IStoring>();

const launchesOf = ({ campaignId, encounterId }: IBattleOfCampaign) =>
  Array.from(storing).filter(
    (launch) =>
      launch.campaignId === campaignId &&
      (!encounterId || launch.encounterId === encounterId),
  );

/** Runs the launch of a campaign's battle, known to the others until it ends. */
export async function storeLaunch(
  { campaignId, encounterId }: IBattleOfCampaign,
  resume: Resume,
  left: AbortSignal,
): Promise<boolean> {
  const done = resume(left);
  const launch = { campaignId, encounterId, resume, done };
  if (campaignId && encounterId) storing.add(launch);
  try {
    return await done;
  } finally {
    storing.delete(launch);
  }
}

/** The launch of this encounter's battle that is being stored, to join it. */
export const launchBeingStored = (
  battle: IBattleOfCampaign,
): Resume | undefined => launchesOf(battle).at(-1)?.resume;

/**
 * Waits for the launches of a campaign, or of one encounter of it, that are
 * being stored now, and shows none of them. One the server refused was never
 * fought. Any other failure is thrown: the battle may count.
 */
export async function untilLaunchesStored(
  campaignId: string,
  encounterId?: string,
): Promise<void> {
  await Promise.all(
    launchesOf({ campaignId, encounterId }).map(({ done }) =>
      done.catch((error: unknown) => {
        if (!(error instanceof EncounterSessionRefused)) throw error;
      }),
    ),
  );
}
