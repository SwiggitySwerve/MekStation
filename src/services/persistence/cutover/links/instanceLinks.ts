/** @spec openspec/specs/campaign-persistence/spec.md */
import { type ICampaignIndex } from './campaignLinks';
/**
 * Campaign unit and pilot instances. Each unit instance keeps its own
 * design version and damage digest, so two instances of one design stay
 * distinguishable. Pilot assignment must agree from both sides.
 */
import { type IDesignIndex, versionKey } from './designLinks';
import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  integer,
  type SqliteLinkReader,
  text,
  textSha256,
} from './sqliteLinkReader';
import {
  type IPilotInstanceIdentity,
  type IUnitInstanceIdentity,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

export function scanInstances(
  reader: SqliteLinkReader,
  designs: IDesignIndex,
  campaigns: ICampaignIndex,
  out: SqliteLinkCollector,
): { units: IUnitInstanceIdentity[]; pilots: IPilotInstanceIdentity[] } {
  const unitRows = reader.table('campaign_unit_instances').rows;
  const pilotRows = reader.table('campaign_pilot_instances').rows;
  const unitsById = indexBy(unitRows, (row) => text(row.cells.id));
  const pilotsById = indexBy(pilotRows, (row) => text(row.cells.id));
  const vaultPilots = indexBy(reader.table('pilots').rows, (row) =>
    text(row.cells.id),
  );

  const units = unitRows.map(
    (row): IUnitInstanceIdentity => ({
      instanceId: text(row.cells.id) ?? '',
      campaignId: text(row.cells.campaign_id) ?? '',
      ref: row.ref,
      designId: text(row.cells.vault_unit_id) ?? '',
      designVersion: integer(row.cells.vault_unit_version) ?? 0,
      assignedPilotInstanceId: text(row.cells.assigned_pilot_instance_id),
      forceId: text(row.cells.force_id),
      damageStateSha256: textSha256(row.cells.damage_state),
    }),
  );
  const pilots = pilotRows.map(
    (row): IPilotInstanceIdentity => ({
      pilotInstanceId: text(row.cells.id) ?? '',
      campaignId: text(row.cells.campaign_id) ?? '',
      ref: row.ref,
      vaultPilotId: text(row.cells.vault_pilot_id),
      assignedUnitInstanceId: text(row.cells.assigned_unit_instance_id),
    }),
  );

  for (const unit of units) {
    out.link({
      kind: SqliteLinkKind.InstanceToDesignVersion,
      from: unit.ref,
      field: 'vault_unit_id+vault_unit_version',
      targetId: `${unit.designId}@${unit.designVersion}`,
      targets: (
        designs.versions.get(versionKey(unit.designId, unit.designVersion)) ??
        []
      ).map((row) => row.ref),
      required: false,
    });
    const pilotId = unit.assignedPilotInstanceId;
    if (pilotId === null) continue;
    const targets = pilotsById.get(pilotId) ?? [];
    out.link({
      kind: SqliteLinkKind.InstanceToPilotInstance,
      from: unit.ref,
      field: 'assigned_pilot_instance_id',
      targetId: pilotId,
      targets: targets.map((row) => row.ref),
      required: true,
    });
    const pilot = pilots.find((entry) => entry.pilotInstanceId === pilotId);
    if (pilot && pilot.assignedUnitInstanceId !== unit.instanceId)
      out.finding(
        SqliteLinkFindingCode.AssignmentNotReciprocal,
        SqliteLinkSeverity.Conflict,
        [unit.ref, pilot.ref],
        `unit instance ${unit.instanceId} names pilot instance ${pilotId}, which is assigned to ${pilot.assignedUnitInstanceId ?? 'no unit'}`,
      );
    if (pilot && pilot.campaignId !== unit.campaignId)
      out.finding(
        SqliteLinkFindingCode.IdentityMismatch,
        SqliteLinkSeverity.Conflict,
        [unit.ref, pilot.ref],
        `unit instance ${unit.instanceId} and pilot instance ${pilotId} belong to different campaigns`,
      );
  }
  for (const [pilotId, claimants] of indexBy(
    units,
    (unit) => unit.assignedPilotInstanceId,
  )) {
    if (claimants.length > 1)
      out.finding(
        SqliteLinkFindingCode.PilotAssignedTwice,
        SqliteLinkSeverity.Conflict,
        claimants.map((unit) => unit.ref),
        `pilot instance ${pilotId} is assigned to ${claimants.length} unit instances`,
      );
  }
  for (const pilot of pilots) {
    if (pilot.vaultPilotId !== null)
      out.link({
        kind: SqliteLinkKind.PilotInstanceToVaultPilot,
        from: pilot.ref,
        field: 'vault_pilot_id',
        targetId: pilot.vaultPilotId,
        targets: (vaultPilots.get(pilot.vaultPilotId) ?? []).map(
          (row) => row.ref,
        ),
        required: true,
      });
    const unitId = pilot.assignedUnitInstanceId;
    if (unitId === null) continue;
    const unit = units.find((entry) => entry.instanceId === unitId);
    if (
      !unitsById.has(unitId) ||
      unit?.assignedPilotInstanceId !== pilot.pilotInstanceId
    )
      out.finding(
        SqliteLinkFindingCode.AssignmentNotReciprocal,
        SqliteLinkSeverity.Conflict,
        unit ? [pilot.ref, unit.ref] : [pilot.ref],
        `pilot instance ${pilot.pilotInstanceId} names unit instance ${unitId}, which does not name it back`,
      );
  }

  // Force rows name a roster unit inside a campaign envelope.
  for (const row of reader.table('force_assignments').rows) {
    const rosterUnitId = text(row.cells.roster_unit_id);
    if (rosterUnitId === null) continue;
    const campaignId = text(row.cells.campaign_id);
    const holders = [...campaigns.parsed.values()].filter(
      (campaign) =>
        (campaignId === null || campaign.identity.campaignId === campaignId) &&
        campaign.identity.roster.some((unit) => unit.unitId === rosterUnitId),
    );
    out.link({
      kind: SqliteLinkKind.ForceAssignmentToRosterUnit,
      from: row.ref,
      field:
        campaignId === null ? 'roster_unit_id' : 'campaign_id+roster_unit_id',
      targetId: rosterUnitId,
      targets: holders.map((campaign) => campaign.row.ref),
      required: true,
    });
  }
  return { units, pilots };
}
