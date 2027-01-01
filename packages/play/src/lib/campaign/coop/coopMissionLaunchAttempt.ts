import type { ICampaign } from '@/types/campaign/Campaign';
import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { MISSION_DEPLOY_LIMIT } from '@/lib/campaign/coop/missionPlaces';
import { encounterPath } from '@/services/encounter/encounterApiPath';

import type { LaunchCoopMissionResult } from './launchCoopMission';

export type CoopMissionLaunchReceipt = Pick<
  Extract<LaunchCoopMissionResult, { ok: true }>,
  'ok' | 'encounterId' | 'gameSessionId' | 'missionMatchId'
>;
export type CoopMissionLaunchOperation = () => Promise<
  CoopMissionLaunchReceipt | Extract<LaunchCoopMissionResult, { ok: false }>
>;
type Progress =
  | { readonly stage: 'preparing' }
  | { readonly stage: 'launching'; readonly launch: CoopMissionLaunchOperation }
  | {
      readonly stage: 'checkpointing';
      readonly receipt: CoopMissionLaunchReceipt;
      readonly resync: boolean;
    }
  | {
      readonly stage: 'navigating';
      readonly receipt: CoopMissionLaunchReceipt;
    };

interface IAttempt {
  busy: boolean;
  /** `request` of the call that prepared what is sent. */
  request?: string;
  progress: Progress;
}

interface ICoopMissionLaunchInput {
  readonly owner: object;
  /** Names the battle. Two calls with one key never run at once. */
  readonly key: readonly string[];
  /**
   * What is asked for in that battle. After a failure another request is
   * prepared anew, which asks the server first whether the battle started.
   * Once the battle is there it changes nothing.
   */
  readonly request?: string;
  readonly prepare: () => Promise<CoopMissionLaunchOperation>;
  readonly checkpoint: (
    receipt: CoopMissionLaunchReceipt,
    resync: boolean,
  ) => Promise<void>;
  readonly navigate: (
    receipt: CoopMissionLaunchReceipt,
  ) => Promise<boolean | void>;
  readonly setIsLaunching: (busy: boolean) => void;
}

export class CoopMissionCheckpointConflict extends Error {}
export class CoopMissionLaunchRefusal extends Error {}
/** The server rolled for these forces first; the next launch starts the battle. */
export class CoopReinforcementsRolled extends Error {
  constructor(readonly forces: readonly string[]) {
    super('The reinforcements have rolled.');
  }
}

const attempts = new WeakMap<object, Map<string, IAttempt>>();

/**
 * The first of these encounters that is linked to a hosted match which is not
 * over. A placeholder has no link, and one begun in single-player is not hosted.
 */
export async function readRecordedCoopEncounter(
  scenarioIds: readonly string[],
  fetchImpl: typeof fetch = fetch,
  /** Matches that are over for the campaign; the next one is a new encounter. */
  overIds: readonly string[] = [],
): Promise<string | null> {
  for (const id of scenarioIds) {
    const response = await fetchImpl(encounterPath(id), {
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) continue;
    if (!response.ok)
      throw new Error('Could not read the host encounter. Try again.');
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || !('encounter' in payload))
      throw new Error('The host encounter response is invalid.');
    const encounter = payload.encounter;
    if (
      !encounter ||
      typeof encounter !== 'object' ||
      !('id' in encounter) ||
      encounter.id !== id
    )
      throw new Error('The host encounter response is invalid.');
    if (
      'gameSessionId' in encounter &&
      isCoopMissionMatchId(encounter.gameSessionId) &&
      !overIds.includes(encounter.gameSessionId)
    )
      return id;
  }
  return null;
}

/**
 * One retained attempt per mission until it is done. Capture the guard before calling anything
 * asynchronous; a rendered disabled button cannot protect two calls in one tick.
 */
export async function runCoopMissionLaunch(
  input: ICoopMissionLaunchInput,
): Promise<
  | { readonly kind: 'busy' | 'complete' }
  | { readonly kind: 'failed'; readonly error: unknown }
> {
  let owned = attempts.get(input.owner);
  if (!owned) {
    owned = new Map();
    attempts.set(input.owner, owned);
  }
  const key = JSON.stringify(input.key);
  let attempt = owned.get(key);
  if (!attempt) {
    attempt = { busy: false, progress: { stage: 'preparing' } };
    owned.set(key, attempt);
  }
  if (attempt.busy) return { kind: 'busy' };
  attempt.busy = true;
  if (
    attempt.progress.stage === 'launching' &&
    attempt.request !== input.request
  )
    attempt.progress = { stage: 'preparing' };
  attempt.request = input.request;
  input.setIsLaunching(true);
  try {
    if (attempt.progress.stage === 'preparing') {
      const launch = await input.prepare();
      attempt.progress = { stage: 'launching', launch };
    }
    if (attempt.progress.stage === 'launching') {
      const receipt = await attempt.progress.launch();
      if (!receipt.ok) {
        if (!receipt.retryable) attempt.progress = { stage: 'preparing' };
        throw receipt.rolled
          ? new CoopReinforcementsRolled(receipt.rolled)
          : new CoopMissionLaunchRefusal(receipt.error);
      }
      attempt.progress = { stage: 'checkpointing', receipt, resync: false };
    }
    if (attempt.progress.stage === 'checkpointing') {
      await input.checkpoint(attempt.progress.receipt, attempt.progress.resync);
      attempt.progress = {
        stage: 'navigating',
        receipt: attempt.progress.receipt,
      };
    }
    if (attempt.progress.stage === 'navigating') {
      const navigated = await input.navigate(attempt.progress.receipt);
      if (navigated === false)
        throw new Error('Navigation was cancelled. Retry to open the mission.');
    }
    // Done. A later launch asks the server, which knows whether this battle
    // is still open or was closed without a result.
    owned.delete(key);
    return { kind: 'complete' };
  } catch (error) {
    if (
      error instanceof CoopMissionCheckpointConflict &&
      attempt.progress.stage === 'checkpointing'
    ) {
      attempt.progress = { ...attempt.progress, resync: true };
    }
    return { kind: 'failed', error };
  } finally {
    attempt.busy = false;
    input.setIsLaunching(false);
  }
}

export type CoopCampaign = ICampaign & {
  readonly coopSession: NonNullable<ICampaign['coopSession']>;
};

export interface ICoopLaunchReadiness {
  readonly allChosen: boolean;
  readonly noDeploy: boolean;
  /** More players deploy than a mission has places for. */
  readonly tooManyDeploy: boolean;
  readonly canLaunch: boolean;
}

export function hasCoopSession(
  campaign: ICampaign | null,
): campaign is CoopCampaign {
  return Boolean(campaign?.coopSession);
}

/** Whether a mission can start with these players' picks, one per player. */
export function coopLaunchReadiness(
  choices: readonly (CoopParticipationChoice | undefined)[],
): ICoopLaunchReadiness {
  const allChosen = choices.length > 1 && !choices.includes(undefined);
  const deploying = choices.filter((choice) => choice === 'deploy').length;
  const noDeploy = allChosen && deploying === 0;
  const tooManyDeploy = deploying > MISSION_DEPLOY_LIMIT;
  return {
    allChosen,
    noDeploy,
    tooManyDeploy,
    canLaunch: allChosen && !noDeploy && !tooManyDeploy,
  };
}
