/**
 * Read-only delivery verification over offline copies (Phase 5): whether
 * every in-flight publication, outcome, cursor and private or audit link
 * survives the copy without being lost or applied twice. See README.md.
 *
 * Opens nothing, reads no global service, network or live store, and
 * writes nothing: every SQLite statement passes the link reader's
 * read-only guard, and the browser snapshot is only decoded.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-replication/spec.md
 */
import {
  inventorySqliteLinks,
  type ISqliteLinkInventory,
  SqliteLinkStore,
} from '../links';
import { SqliteLinkReader } from '../links/sqliteLinkReader';
import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { checkBrowserPublications } from './browserPublications';
import { compareText, type IDeliveryContext } from './deliveryContext';
import { checkDeliveryCursors } from './deliveryCursors';
import {
  COPIED_DELIVERY_FORMAT,
  DeliveryIssueCode,
  DeliveryIssueSeverity,
  type ICopiedDeliveryInput,
  type ICopiedDeliveryVerification,
} from './deliveryTypes';
import { checkHostedPublications } from './hostedPublications';
import { checkInboxBatches, checkOutcomeDelivery } from './outcomeDelivery';
import { checkPrivateAuditLinks } from './privateAuditLinks';

function assertHandles(input: ICopiedDeliveryInput): void {
  const { campaign, matches, snapshot } = input;
  if (!campaign && !matches && !snapshot)
    throw new Error('Supply a campaign handle, a match handle or a snapshot');
  if (campaign && campaign === matches)
    throw new Error('The campaign and match stores need separate handles');
  for (const db of [campaign, matches])
    if (db && !db.open) throw new Error('Every supplied handle must be open');
}

export async function verifyCopiedDelivery(
  input: ICopiedDeliveryInput,
): Promise<ICopiedDeliveryVerification> {
  return inventoryAndVerifyDelivery(input).delivery;
}

/** Keep the inventory and the delivery proof bound to the same handles. */
export function inventoryAndVerifyDelivery(input: ICopiedDeliveryInput): {
  readonly links: ISqliteLinkInventory | null;
  readonly delivery: ICopiedDeliveryVerification;
} {
  assertHandles(input);
  const links: ISqliteLinkInventory | null =
    input.campaign || input.matches
      ? inventorySqliteLinks({
          campaign: input.campaign,
          matches: input.matches,
        })
      : null;
  const ctx: IDeliveryContext = {
    campaign: input.campaign
      ? new SqliteLinkReader(SqliteLinkStore.Campaign, input.campaign)
      : null,
    matches: input.matches
      ? new SqliteLinkReader(SqliteLinkStore.Matches, input.matches)
      : null,
    links,
    issues: [],
  };

  const hosted = {
    ...checkHostedPublications(ctx),
    ...checkOutcomeDelivery(ctx),
  };
  const inbox = { receipts: checkInboxBatches(ctx) };
  const delivery = checkDeliveryCursors(ctx);
  const privacy = checkPrivateAuditLinks(ctx);
  const browser = input.snapshot
    ? checkBrowserPublications(ctx, input.snapshot)
    : {
        proof: null,
        counts: {
          publicationsPending: 0,
          publicationsAcknowledged: 0,
          pendingAlreadyApplied: 0,
        },
      };

  const issues = [...ctx.issues].sort(
    (a, b) =>
      compareText(a.code, b.code) ||
      compareText(a.id ?? '', b.id ?? '') ||
      compareText(a.detail, b.detail),
  );
  const tally = Object.fromEntries(
    Object.values(DeliveryIssueCode).map((code) => [
      code,
      issues.filter((issue) => issue.code === code).length,
    ]),
  ) as Record<DeliveryIssueCode, number>;
  const tables = [ctx.campaign, ctx.matches]
    .flatMap((reader) => reader?.digestsRead() ?? [])
    .sort(
      (a, b) => compareText(a.store, b.store) || compareText(a.table, b.table),
    );
  const body = {
    format: COPIED_DELIVERY_FORMAT,
    clean: !issues.some(
      (issue) => issue.severity === DeliveryIssueSeverity.Blocking,
    ),
    issues,
    counts: {
      hosted,
      inbox,
      delivery,
      privacy,
      browser: browser.counts,
      issues: tally,
    },
    tables,
    sqliteInventoryHash: links?.inventoryHash ?? null,
    snapshotProof: browser.proof,
  } as const;
  return {
    links,
    delivery: { ...body, proofHash: sha256Hex(canonicalJson(body)) },
  };
}
