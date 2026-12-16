/**
 * Plain-language refusal for a co-op participation pick.
 *
 * The campaign sync server answers a refused `CampaignParticipation` with
 * an `Error` frame and no intent id (bindCampaignSyncConnection
 * `handleCampaignParticipation`). The reasons below are emitted only by
 * that path (authorizeCampaignParticipation.ts), and a seat's socket only
 * carries its own player's sends, so a matching frame refers to this
 * page's last pick. Any other reason is not attributed.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

export enum ParticipationRefusalReason {
  ConflictingChoice = 'conflicting-choice',
  ForeignForce = 'foreign-force',
  StaleRevision = 'stale-revision',
  RebindRequired = 'rebind-required',
}

const REFUSAL_CODES: Readonly<Record<ParticipationRefusalReason, string>> = {
  [ParticipationRefusalReason.ConflictingChoice]: 'INVALID_INTENT',
  [ParticipationRefusalReason.ForeignForce]: 'INVALID_INTENT',
  [ParticipationRefusalReason.StaleRevision]: 'INVALID_INTENT',
  [ParticipationRefusalReason.RebindRequired]: 'AUTH_REJECTED',
};

const REFUSAL_TEXT: Readonly<Record<ParticipationRefusalReason, string>> = {
  [ParticipationRefusalReason.ConflictingChoice]:
    'The server refused your change because your pick for this mission was already confirmed.',
  [ParticipationRefusalReason.ForeignForce]:
    'The server refused your pick because another player has already claimed this force for the mission.',
  [ParticipationRefusalReason.StaleRevision]:
    'The server refused your pick because your copy of the campaign is out of date.',
  [ParticipationRefusalReason.RebindRequired]:
    'The server refused your pick because it could not confirm your seat.',
};

const CHOICE_LABEL: Readonly<Record<CoopParticipationChoice, string>> = {
  deploy: 'Deploy',
  'command-hq': 'Command HQ',
};

interface IErrorFrameLike {
  readonly kind: string;
  readonly matchId?: string;
  readonly code?: string;
  readonly reason?: string;
}

function isParticipationRefusalReason(
  reason: string | undefined,
): reason is ParticipationRefusalReason {
  return (
    reason !== undefined &&
    (Object.values(ParticipationRefusalReason) as string[]).includes(reason)
  );
}

/** The refusal reason when `message` refuses this match's participation pick. */
export function participationRefusalReason(
  message: IErrorFrameLike,
  matchId: string,
): ParticipationRefusalReason | null {
  if (message.kind !== 'Error' || message.matchId !== matchId) return null;
  if (!isParticipationRefusalReason(message.reason)) return null;
  return REFUSAL_CODES[message.reason] === message.code ? message.reason : null;
}

/**
 * What the player reads. With a confirmed pick the page shows that pick
 * again; without one nothing was saved and launch stays unavailable.
 */
export function participationRefusalMessage(
  reason: ParticipationRefusalReason,
  confirmedChoice: CoopParticipationChoice | null,
): string {
  const outcome = confirmedChoice
    ? `It was not saved. Your confirmed pick, ${CHOICE_LABEL[confirmedChoice]}, still stands.`
    : 'It was not saved, and your pick is not confirmed, so the mission cannot launch from here.';
  return `${REFUSAL_TEXT[reason]} ${outcome}`;
}
