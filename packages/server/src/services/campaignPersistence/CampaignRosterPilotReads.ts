/**
 * Which vault pilots a campaign still names. The pilot repository has no
 * lookup from a pilot to the campaigns that use it, so this one query owns
 * the answer for every caller.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

/**
 * Read each roster once for the whole batch. If a record cannot be read,
 * we cannot prove its pilots are unused, so every candidate counts as named.
 * With `campaignIds`, only those campaigns are read, and an unreadable
 * record elsewhere does not matter.
 */
export function pilotsNamedByCampaigns(
  db: Database.Database,
  pilotIds: readonly string[],
  campaignIds?: readonly string[],
): ReadonlySet<string> {
  if (!pilotIds.length || campaignIds?.length === 0) return new Set();
  const scope = JSON.stringify(campaignIds ?? []);
  const within = (column: string) =>
    campaignIds ? ` AND ${column} IN scope` : '';
  if (
    db
      .prepare(`WITH scope(id) AS (SELECT value FROM json_each(?))
    SELECT 1 FROM campaigns WHERE NOT json_valid(payload)${within('id')} LIMIT 1`)
      .get(scope)
  )
    return new Set(pilotIds);
  const used = db
    .prepare(
      `WITH candidates(id) AS (SELECT value FROM json_each(?)),
       scope(id) AS (SELECT value FROM json_each(?))
       SELECT vault_pilot_id FROM campaign_pilot_instances
       WHERE vault_pilot_id IN candidates${within('campaign_id')}
       UNION
       SELECT json_extract(member.value, '$.pilotId') AS pilot_id
       FROM campaigns c, json_each(c.payload, '$.body.rosterProjection') roster,
            json_each(roster.value) member
       WHERE roster.key IN ('pilots','units') AND roster.type='array'
         AND member.type='object' AND pilot_id IN candidates${within('c.id')}`,
    )
    .pluck()
    .all(JSON.stringify(pilotIds), scope) as string[];
  return new Set(used);
}
