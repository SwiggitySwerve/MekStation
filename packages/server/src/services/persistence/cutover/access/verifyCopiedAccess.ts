/**
 * See README.md.
 *
 * @see docs/CAMPAIGN-HOUSE-RULES.md (Phase 5)
 */
import {
  canonicalJson,
  compareText,
  sha256Hex,
} from '../sqlite/sqliteCanonical';
import {
  CAMPAIGN_ACCESS_TABLES,
  createAccessContext,
  MATCH_SESSION_TABLE,
} from './accessContext';
import {
  COPIED_ACCESS_REPORT_FORMAT,
  type ICopiedAccessHandles,
  type ICopiedAccessReport,
} from './accessTypes';
import {
  checkAccessGuards,
  checkCursors,
  checkGrants,
  checkHostAuthority,
} from './grantChecks';
import {
  checkParticipants,
  checkSeatCredentials,
  checkSessionHosts,
} from './seatChecks';

export function verifyCopiedAccess(
  handles: ICopiedAccessHandles,
): ICopiedAccessReport {
  const context = createAccessContext(handles);
  checkAccessGuards(context);
  const campaigns = checkHostAuthority(context);
  const grants = checkGrants(context);
  const cursors = checkCursors(context);
  const participants = checkParticipants(context);
  const sessions = checkSessionHosts(context, participants.sessions);
  const seats = checkSeatCredentials(context);

  const absentTables = CAMPAIGN_ACCESS_TABLES.filter(
    (table) => !context.campaign.has(table),
  ) as string[];
  if (context.matches && !context.matches.has(MATCH_SESSION_TABLE))
    absentTables.push(MATCH_SESSION_TABLE);
  absentTables.sort(compareText);

  const issues = context.issues.sorted();
  const counts = {
    campaigns,
    grants,
    participants: participants.counts,
    cursors,
    seats,
    sessions,
  };
  const tables = [
    ...context.campaign.digestsRead(),
    ...(context.matches?.digestsRead() ?? []),
  ].sort((a, b) =>
    compareText(`${a.store}\0${a.table}`, `${b.store}\0${b.table}`),
  );
  const clean = issues.length === 0;
  return {
    format: COPIED_ACCESS_REPORT_FORMAT,
    clean,
    issues,
    counts,
    absentTables,
    proofHash: sha256Hex(
      canonicalJson({
        format: COPIED_ACCESS_REPORT_FORMAT,
        asOf: handles.asOf ?? null,
        clean,
        issues,
        counts,
        absentTables,
        tables,
      }),
    ),
  };
}
