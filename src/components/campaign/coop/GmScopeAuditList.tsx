/**
 * GM scope audit list (task 3.6).
 *
 * Renders the campaign event stream the GM receives WITH each event's
 * scope shown. The scope classification decided at emission is what
 * every downstream filter, projection, and snapshot obeys, so if a
 * misclassification is not visible to a human it is not auditable at
 * all - this list is the surface that makes it visible.
 *
 * GM-only by construction: the caller renders it solely on the host
 * surface, and a guest is never handed the full stream to render.
 */

import type {
  CampaignEventScope,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { formatAuditEventType } from '@/components/audit/auditEventFormatters';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { campaignScopeLabel } from '@/components/campaign/campaignScopeLabels';
import { Badge } from '@/components/ui';

import { guestName } from './useCoopParticipants';

export interface GmScopeAuditListProps {
  /** Events in receipt order; the newest is rendered first. */
  readonly events: readonly ICampaignEvent[];
  /** Cap on rendered rows so a long campaign cannot flood the panel. */
  readonly limit?: number;
}

const DEFAULT_LIMIT = 25;

/** Distinct hues make a misfiled event stand out at a glance. */
const SCOPE_VARIANTS: Partial<Record<CampaignEventScope, 'amber' | 'emerald'>> =
  { gm: 'amber', campaign: 'emerald' };

/**
 * One audit row: sequence, the event type in words, and the scope it was
 * stamped with at emission.
 */
function auditRow(
  event: ICampaignEvent,
  playerName: (participantId: string) => string,
): React.ReactElement {
  return (
    <li
      key={`${event.sequence}-${event.type}`}
      data-testid={`gm-scope-audit-row-${event.sequence}`}
      className="border-border-theme bg-surface-base/60 flex items-center justify-between gap-3 rounded border px-2 py-1.5"
    >
      <span className="text-text-theme-secondary font-mono text-xs">
        {event.sequence}
      </span>
      <span className="text-text-theme-primary flex-1 truncate text-xs">
        {formatAuditEventType(event.type)}
      </span>
      <Badge
        data-testid={`gm-scope-audit-scope-${event.sequence}`}
        variant={SCOPE_VARIANTS[event.scope] ?? 'sky'}
        size="sm"
      >
        {campaignScopeLabel(event.scope, playerName)}
      </Badge>
    </li>
  );
}

/**
 * The GM's per-event scope audit panel. Renders nothing when the stream
 * is empty so an idle campaign shows no empty chrome.
 */
export function GmScopeAuditList(
  props: GmScopeAuditListProps,
): React.ReactElement | null {
  const { events, limit = DEFAULT_LIMIT } = props;
  if (events.length === 0) return null;
  const rows = [...events].reverse().slice(0, limit);
  // Players named in the stream, in the order it first names them.
  const guestIds = Array.from(
    new Set(
      events.flatMap(({ scope }) =>
        scope.startsWith('player:') ? [scope.slice('player:'.length)] : [],
      ),
    ),
  );
  const playerName = (participantId: string): string =>
    guestName(participantId, guestIds);

  return (
    <CampaignPanel
      title="Event Scope Audit"
      level={3}
      data-testid="gm-scope-audit"
      className="mt-4"
    >
      <ul className="space-y-1">
        {rows.map((event) => auditRow(event, playerName))}
      </ul>
    </CampaignPanel>
  );
}
