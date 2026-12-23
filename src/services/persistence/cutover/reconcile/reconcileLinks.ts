/**
 * Every reference a browser item makes, resolved against the browser
 * snapshot, the SQLite inventory and the carried file histories. Required
 * targets missing everywhere block; optional ones are listed as absent.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  type IBrowserInventoryItem,
  type IBrowserInventoryLink,
} from '@/services/persistence/cutover/browser';

import { text } from '../links/sqliteLinkReader';
import {
  block,
  browserRef,
  fileStreams,
  type IJoinContext,
  sqliteBattle,
} from './reconcileContext';
import {
  type ILinkJoin,
  LinkResolution,
  ReconcileBlockerCode,
} from './reconcileTypes';

interface ITargets {
  readonly designs: ReadonlySet<string>;
  readonly campaigns: ReadonlySet<string>;
  readonly matches: ReadonlySet<string>;
  readonly vaultPilots: ReadonlySet<string>;
  readonly sqlitePilots: ReadonlySet<string>;
}

function targetsOf(ctx: IJoinContext): ITargets {
  const ids = (kinds: readonly Kind[]) =>
    new Set(
      ctx.inventory.items.flatMap((item) =>
        kinds.includes(item.kind) && item.id ? [item.id] : [],
      ),
    );
  const matches = ids([Kind.Match]);
  for (const item of ctx.inventory.items) {
    if (item.kind !== Kind.MatchEvent) continue;
    const id = item.links.find((link) => link.kind === LinkKind.Match)?.id;
    if (id) matches.add(id);
  }
  return {
    designs: ids([Kind.CustomUnitDesign]),
    campaigns: ids([Kind.ActiveCampaignCopy, Kind.CampaignRecord]),
    matches,
    vaultPilots: ids([Kind.VaultPilot]),
    sqlitePilots: new Set(
      (ctx.reader?.table('pilots').rows ?? []).flatMap((row) => {
        const id = text(row.cells.id);
        return id ? [id] : [];
      }),
    ),
  };
}

function resolveDesign(
  ctx: IJoinContext,
  targets: ITargets,
  item: IBrowserInventoryItem,
  link: IBrowserInventoryLink,
): LinkResolution[] {
  const identity = ctx.sqlite.designs.find((d) => d.designId === link.id);
  const resolved = [
    ...(targets.designs.has(link.id) ? [LinkResolution.Browser] : []),
    ...(identity ? [LinkResolution.Sqlite] : []),
  ];
  const refs = {
    browser: [browserRef(item)],
    sqlite: identity ? [identity.ref] : [],
  };
  if (link.version !== undefined && identity) {
    if (!identity.versions.some((v) => v.version === link.version)) {
      block(
        ctx,
        ReconcileBlockerCode.DesignVersionMissing,
        link.id,
        refs,
        `pinned version ${link.version}; SQLite holds ${identity.versions.map((v) => v.version).join(', ') || 'none'}`,
      );
    }
  } else if (link.version !== undefined && resolved.length > 0) {
    block(
      ctx,
      ReconcileBlockerCode.DesignVersionUnverifiable,
      link.id,
      refs,
      `pinned version ${link.version} of a design the browser keeps unversioned`,
    );
  }
  return resolved;
}

function resolveMatch(
  ctx: IJoinContext,
  targets: ITargets,
  id: string,
): LinkResolution[] {
  return [
    ...(targets.matches.has(id) ? [LinkResolution.Browser] : []),
    ...(sqliteBattle(ctx, id) ? [LinkResolution.Sqlite] : []),
    ...(fileStreams(ctx, id).length > 0 ? [LinkResolution.Files] : []),
  ];
}

function resolveLink(
  ctx: IJoinContext,
  targets: ITargets,
  item: IBrowserInventoryItem,
  link: IBrowserInventoryLink,
): ILinkJoin {
  let resolved: LinkResolution[];
  let required = true;
  switch (link.kind) {
    case LinkKind.CustomDesign:
      resolved = resolveDesign(ctx, targets, item, link);
      break;
    case LinkKind.CanonicalUnit:
      resolved = [LinkResolution.CatalogNotChecked];
      break;
    case LinkKind.Campaign:
      resolved = [
        ...(targets.campaigns.has(link.id) ? [LinkResolution.Browser] : []),
        ...(ctx.sqlite.campaigns.some((c) => c.campaignId === link.id)
          ? [LinkResolution.Sqlite]
          : []),
      ];
      break;
    case LinkKind.Match:
      resolved = resolveMatch(ctx, targets, link.id);
      // Processed ids and quarantined deltas outlive their purged logs.
      required = item.kind === Kind.PendingOutcome;
      break;
    default:
      // In-snapshot links: the inventory already resolved and flagged them.
      resolved = link.state === 'resolved' ? [LinkResolution.Browser] : [];
      required = link.state === 'external';
  }
  if (resolved.length === 0) {
    resolved = [required ? LinkResolution.Dangling : LinkResolution.Absent];
    if (required) {
      block(
        ctx,
        ReconcileBlockerCode.DanglingReference,
        link.id,
        { browser: [browserRef(item)] },
        `${item.kind} ${link.kind} reference held by no store`,
      );
    }
  }
  return {
    from: browserRef(item),
    kind: link.kind,
    targetId: link.id,
    version: link.version ?? null,
    resolvedIn: resolved,
  };
}

export function joinLinks(ctx: IJoinContext): ILinkJoin[] {
  const targets = targetsOf(ctx);
  const joins: ILinkJoin[] = [];
  for (const item of ctx.inventory.items) {
    for (const link of item.links) {
      joins.push(
        link.state === 'dangling'
          ? // The inventory already flagged the item; listed, not re-raised.
            {
              from: browserRef(item),
              kind: link.kind,
              targetId: link.id,
              version: link.version ?? null,
              resolvedIn: [LinkResolution.Dangling],
            }
          : resolveLink(ctx, targets, item, link),
      );
    }
    if (item.kind === Kind.RosterPilot && item.id) {
      // A roster pilot without a vault record is an NPC: optional.
      const resolved = [
        ...(targets.vaultPilots.has(item.id) ? [LinkResolution.Browser] : []),
        ...(targets.sqlitePilots.has(item.id) ? [LinkResolution.Sqlite] : []),
      ];
      joins.push({
        from: browserRef(item),
        kind: 'roster-pilot-to-vault-pilot',
        targetId: item.id,
        version: null,
        resolvedIn: resolved.length > 0 ? resolved : [LinkResolution.Absent],
      });
    }
  }
  return joins;
}
