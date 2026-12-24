/**
 * Campaign share panel (task 2.2).
 *
 * Lets the owner of a campaign hand out scoped access, see who currently
 * holds it, and withdraw it.
 *
 * Two presentation decisions carry weight:
 *
 * - Revoked grants stay listed, visibly marked. Dropping them would
 *   leave the owner unable to tell "never shared with them" from
 *   "shared and later withdrawn", which is exactly the question you ask
 *   when auditing access.
 * - A replica renders NO share controls at all. A replica holds someone
 *   else's campaign under a grant that may be narrower than what it
 *   would hand on; the server refuses such a request anyway, but showing
 *   a control that always fails is its own kind of lie.
 *
 * Presentational: the caller owns fetching and mutation, so this panel
 * can be exercised without a live server.
 */

import React from 'react';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { CampaignAuthority } from '@/types/campaign/SerializedCampaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { campaignScopeLabel } from '@/components/campaign/campaignScopeLabels';
import { guestName } from '@/components/campaign/coop/useCoopParticipants';
import { Badge, Button, Notice } from '@/components/ui';

export interface CampaignSharePanelProps {
  /**
   * Stored D2 authority for the campaign being viewed. Null for a legacy
   * browser copy, which has no server record and therefore no authority
   * to report - inventing `source` for it is the exact guess D2 removes.
   */
  readonly authority: CampaignAuthority | null;
  /** Grants the server reported, newest first; revoked ones included. */
  readonly grants: readonly ICampaignGrant[];
  /** Invoked when the owner withdraws a grant. */
  readonly onRevoke?: (grantId: string) => void;
  /**
   * True for a browser copy this server has never held (D8). Such a copy
   * is perfectly readable and is NOT an error, but it cannot be shared:
   * there is no source instance to hand access to.
   */
  readonly legacyUnadopted?: boolean;
  /** The control that opens the campaign to other players. */
  readonly children?: React.ReactNode;
}

/** Renders one grant row: who holds it, at what scope, and its state. */
function grantRow(
  grant: ICampaignGrant,
  playerName: (participantId: string) => string,
  onRevoke: (grantId: string) => void,
): React.ReactElement {
  const revoked = grant.revokedAt != null;
  return (
    <CampaignRow
      key={grant.grantId}
      data-testid={`share-grant-${grant.grantId}`}
      level={4}
      title={playerName(grant.participantId)}
      actions={
        revoked ? (
          <Badge
            data-testid={`share-grant-revoked-${grant.grantId}`}
            variant="muted"
            size="sm"
          >
            Revoked
          </Badge>
        ) : (
          <Button
            variant="danger"
            data-testid={`share-grant-revoke-${grant.grantId}`}
            onClick={() => onRevoke(grant.grantId)}
          >
            Revoke
          </Button>
        )
      }
    >
      <p
        data-testid={`share-grant-scopes-${grant.grantId}`}
        className="text-text-theme-secondary truncate text-xs"
      >
        {grant.scopes
          .map((scope) => campaignScopeLabel(scope, playerName))
          .join(', ')}
      </p>
    </CampaignRow>
  );
}

/**
 * The share surface. Renders a notice instead of controls whenever this
 * host cannot actually hand out access: a legacy copy has no source to
 * share from, and a replica holds someone else's campaign.
 */
export function CampaignSharePanel(
  props: CampaignSharePanelProps,
): React.ReactElement | null {
  const {
    authority,
    grants,
    legacyUnadopted = false,
    onRevoke = () => {
      /* caller wires the mutation */
    },
    children,
  } = props;

  // Checked before authority, because a legacy copy has none. Saying so
  // beats the alternative this replaces - a share panel that silently
  // renders nothing, leaving the owner to guess why.
  if (legacyUnadopted) {
    return (
      <section data-testid="campaign-share-panel" className="mt-4">
        <Notice tone="warning" data-testid="campaign-share-legacy-notice">
          This campaign is a legacy copy stored only in this browser. Adopt it
          onto this server to share it with other players.
        </Notice>
        {children}
      </section>
    );
  }

  if (authority === null) return <>{children}</>;

  if (authority.role === 'replica') {
    return (
      <section data-testid="campaign-share-panel" className="mt-4">
        <Notice tone="info" data-testid="campaign-share-replica-notice">
          This is a shared copy of a campaign hosted elsewhere. Sharing and
          revoking are done by the campaign owner.
        </Notice>
        {children}
      </section>
    );
  }

  // Grants arrive newest first; a player's number follows the oldest.
  const guestIds = Array.from(
    new Set([...grants].reverse().map((grant) => grant.participantId)),
  );
  const playerName = (participantId: string): string =>
    guestName(participantId, guestIds);

  return (
    <CampaignPanel
      title="Shared Access"
      level={3}
      data-testid="campaign-share-panel"
      className="mt-4"
    >
      {grants.length === 0 ? (
        <p
          data-testid="campaign-share-empty"
          className="text-text-theme-muted text-sm"
        >
          This campaign has not been shared.
        </p>
      ) : (
        <ul className="space-y-2">
          {grants.map((grant) => grantRow(grant, playerName, onRevoke))}
        </ul>
      )}
      {children}
    </CampaignPanel>
  );
}
