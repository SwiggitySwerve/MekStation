/**
 * Campaign viewer authority identity and the launch verdict and precedence
 * shapes.
 */
import type { ICampaignSessionMembership } from '@/lib/events/storeCapabilityPorts';
import type { CampaignProgressionRefusal } from '@/lib/multiplayer/server/CampaignProgressionGate';
import type { ICampaignWireViewer } from '@/lib/multiplayer/server/campaignWireScopeBoundary';

/** Canonical v1 authority identity of one viewer. Includes membership
 * incarnation and proven public scope, never presentation state.
 */
export function campaignViewerAuthorityFingerprint(
  membership: ICampaignSessionMembership,
  viewer: ICampaignWireViewer,
): string {
  return JSON.stringify([
    1,
    membership.campaignId,
    membership.sessionId,
    membership.participantId,
    membership.seat,
    membership.boundAt,
    viewer.participantId,
    viewer.isGm,
  ]);
}

/** Strict branch/saga/artifact context. `unavailable` is an unreadable input, never known absence. */
export type CampaignLaunchPrecedence =
  | { readonly kind: 'clear' }
  | {
      readonly kind: 'blocked';
      readonly reason: CampaignProgressionRefusal['reason'];
    }
  | { readonly kind: 'unavailable' };

export type CampaignLaunchVerdict =
  | { readonly kind: 'ready' }
  | { readonly kind: 'not-converged'; readonly reason: 'fresh-request' }
  | {
      readonly kind: 'not-converged';
      readonly reason: 'participants-behind';
      readonly participantIds: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly reason:
        | CampaignProgressionRefusal['reason']
        | 'evidence-unavailable'
        | 'history-integrity'
        | 'context-mismatch'
        | 'gm-required';
    };
