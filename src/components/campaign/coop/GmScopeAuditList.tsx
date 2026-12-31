/**
 * The campaign event stream with each event's scope, so that a wrong
 * classification is visible. Only the host surface may render it.
 */

import type {
  CampaignEventScope,
  CampaignEventType,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { formatAuditEventType } from '@/components/audit/auditEventFormatters';
import { campaignScopeLabel } from '@/components/campaign/campaignScopeLabels';
import { Badge, Disclosure } from '@/components/ui';
import { KindLogRow, type LogKind } from '@/components/ui/LogKind';

import { guestName } from './useCoopParticipants';

export interface GmScopeAuditListProps {
  /** Events in receipt order; the newest is rendered first. */
  readonly events: readonly ICampaignEvent[];
}

/** Cap on rendered rows so a long campaign cannot flood the panel. */
const DEFAULT_LIMIT = 25;

/** Distinct hues make a misfiled event stand out at a glance. */
const SCOPE_VARIANTS: Partial<Record<CampaignEventScope, 'amber' | 'emerald'>> =
  { gm: 'amber', campaign: 'emerald' };

/** What each event is about, for the icon of its row. */
const EVENT_KINDS: Readonly<Record<CampaignEventType, LogKind>> = {
  CampaignDayAdvanced: 'date',
  FundsChanged: 'finances',
  PilotHired: 'hired',
  ContractAccepted: 'contract',
  RosterUnitChanged: 'unit',
  SalvageAllocated: 'salvage',
  ParticipantRemoved: 'left',
  CampaignMissionLaunched: 'mission',
  MissionForceChosen: 'company',
  BattleResultRecorded: 'battle',
  CampaignSnapshotPublished: 'campaign',
};

/**
 * One audit row: the event's icon, sequence and type in words, and the scope it
 * was stamped with at emission.
 */
function auditRow(
  event: ICampaignEvent,
  playerName: (participantId: string) => string,
): React.ReactElement {
  return (
    <li key={`${event.sequence}-${event.type}`}>
      <KindLogRow
        kind={EVENT_KINDS[event.type] ?? 'system'}
        // The type's name says it.
        word=""
        text={
          <>
            <span className="text-text-theme-secondary font-mono text-xs">
              {event.sequence}
            </span>{' '}
            {formatAuditEventType(event.type)}
          </>
        }
        result={
          <Badge
            data-testid={`gm-scope-audit-scope-${event.sequence}`}
            variant={SCOPE_VARIANTS[event.scope] ?? 'sky'}
            size="sm"
          >
            {campaignScopeLabel(event.scope, playerName)}
          </Badge>
        }
        data-testid={`gm-scope-audit-row-${event.sequence}`}
      />
    </li>
  );
}

/**
 * The snapshot each connection starts from. It is sent with a negative
 * sequence because it is not an event of the campaign's log.
 */
const isConnectionBaseline = ({ type, sequence }: ICampaignEvent): boolean =>
  type === 'CampaignSnapshotPublished' && sequence < 0;

/**
 * The GM's per-event scope audit, without connection baselines: a folded line
 * of the panel it stands in. Renders nothing when no event is left so an idle
 * campaign shows no empty chrome.
 */
export function GmScopeAuditList(
  props: GmScopeAuditListProps,
): React.ReactElement | null {
  const events = props.events.filter((event) => !isConnectionBaseline(event));
  if (events.length === 0) return null;
  const rows = [...events].reverse().slice(0, DEFAULT_LIMIT);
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
    <Disclosure
      title="Who Can See Recent Changes"
      data-testid="gm-scope-audit"
      frame="line"
      className="mt-3"
    >
      <p
        data-testid="host-command-authority-private"
        className="text-text-theme-secondary mb-2 text-sm"
      >
        Only the host sees this list, private changes included.
      </p>
      <ul className="space-y-1">
        {rows.map((event) => auditRow(event, playerName))}
      </ul>
    </Disclosure>
  );
}
