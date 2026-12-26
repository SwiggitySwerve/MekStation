import type { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
/**
 * Server-side solo campaign enrollment.
 *
 * Turns the creation wizard's validated intent into the initial envelope for
 * `createSoloCampaign`, inside the caller's open write transaction. Pilots are
 * registered in the vault with default statistics, every roster design must
 * resolve from the server's own catalog or saved library revision, and the
 * construction maxima come from that same revision. Anything unresolved,
 * unsupported or inconsistent throws, so the caller's transaction rolls back
 * the pilots it registered.
 */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  SerializedCampaign,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import {
  type AssignedConstruction,
  adaptAssignedConstruction,
} from '@/engine/adapters/adaptAssignedDesign';
import { createCampaignRootForce } from '@/lib/campaign/campaignRootForce';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import { openSoloUnitMarket } from '@/lib/campaign/markets/soloUnitMarket';
import {
  designFacts,
  unitMaxStateFromAdapted,
} from '@/lib/campaign/maxState/unitMaxStateResolver';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { applyPreset } from '@/lib/campaign/presetService';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { customEnrollmentRefusal } from '@/lib/campaign/wizard/customEnrollmentRefusal';
import {
  checkWizardAssignments,
  getAssignedUnitIdForPilot,
  initialRosterPilotEntry,
  wizardPilotName,
  wizardPilotOptions,
} from '@/lib/campaign/wizard/wizardEnrollment';
import { CANONICAL_LIBRARY_SOURCE_VERSION } from '@/lib/game-plugin/mekstationGamePlugin';
import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createCampaign } from '@/types/campaign/Campaign';
import {
  campaignDateFrom,
  DEFAULT_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import {
  type SoloEnrollment,
  type SoloEnrollmentUnit,
  soloEnrollmentSchema,
} from '@/types/campaign/SoloEnrollment';
import { customCombatSnapshotFamily } from '@/types/contracts/CustomCombatSnapshot';
import { campaignFieldsFamily } from '@/types/unit/CombatUnitFamily';
import { entryAt } from '@/utils/indexed';

import { getOrCreateHostInstanceId } from './campaignHostInstance';
import { soloDatabase } from './soloAuthority';

export class SoloEnrollmentError extends Error {}

type PilotAssignments = Readonly<Record<string, string>>;

/** One-to-one assignments over known ids, covering every roster unit. */
function resolveAssignments(input: SoloEnrollment): PilotAssignments {
  const { assignments, issues } = checkWizardAssignments(input);
  if (issues.length > 0) throw new SoloEnrollmentError(issues[0]);
  return assignments;
}

interface IEnrolledDesign {
  readonly unit: IRosterUnitProjection & { readonly tonnage: number };
  readonly maxState: IUnitMaxState;
}

/**
 * Resolve the design exactly as the save will pin it, or throw. A unit bought
 * from the market states no tonnage.
 */
export function enrollDesign(
  unit: Omit<SoloEnrollmentUnit, 'tonnage'> & { readonly tonnage?: number },
  pilotId: string,
): IEnrolledDesign {
  const unitSource = unit.unitSource ?? 'canonical';
  const refusal = customEnrollmentRefusal({ ...unit, unitSource });
  if (refusal) throw new SoloEnrollmentError(refusal);
  if (
    unitSource === 'canonical' &&
    unit.sourceVersion !== undefined &&
    unit.sourceVersion !== CANONICAL_LIBRARY_SOURCE_VERSION
  )
    throw new SoloEnrollmentError(
      `"${unit.name}" names a library revision for a catalog design.`,
    );
  const sourceVersion = unit.sourceVersion ?? CANONICAL_LIBRARY_SOURCE_VERSION;
  const { unitRef } = unit;
  const unavailable = () =>
    new SoloEnrollmentError(
      `Design ${unitRef} for "${unit.name}" is unavailable or unsupported.`,
    );
  const data = resolveAssignedConstruction(soloDatabase(), {
    unitRef,
    unitSource,
    sourceVersion,
  });
  if (data === null) throw unavailable();
  const design = JSON.parse(data) as {
    readonly id?: unknown;
    readonly tonnage?: number;
    readonly family?: unknown;
    readonly unitType?: unknown;
  };
  let maxState: IUnitMaxState;
  try {
    // Throws when the design does not match its reference.
    const adapted = adaptAssignedConstruction(unitRef, {
      unitSource,
      design,
    } as AssignedConstruction);
    const snapshot = adapted.customUnitDefinition;
    if (
      unitSource === 'custom' &&
      (!snapshot || !campaignFieldsFamily(customCombatSnapshotFamily(snapshot)))
    )
      throw unavailable();
    maxState = unitMaxStateFromAdapted(unit.id, adapted, {
      ...(unitSource === 'custom' && {
        designRevision: { unitRef, version: sourceVersion },
      }),
      ...designFacts(design),
    });
  } catch (error) {
    if (error instanceof SoloEnrollmentError) throw error;
    throw unavailable();
  }
  // A platoon's file states no tons; they are what its men and guns weigh.
  const tonnage =
    design.tonnage || (maxState.newPrice?.upkeep?.tons ?? unit.tonnage ?? 0);
  if (
    unit.tonnage !== undefined &&
    design.tonnage !== undefined &&
    design.tonnage !== unit.tonnage
  )
    throw new SoloEnrollmentError(
      `"${unit.name}" does not match the tonnage of ${unitRef}.`,
    );
  return {
    maxState,
    unit: {
      unitId: unit.id,
      unitName: unit.name,
      pilotId,
      unitRef,
      unitSource,
      sourceVersion,
      chassisVariant: unit.name,
      readiness: 'Ready',
      tonnage,
    },
  };
}

/**
 * Run one roster design through the same check enrollment runs, without a
 * transaction or any write, and return the refusal it would throw.
 */
export function soloEnrollmentDesignRefusal(
  unit: SoloEnrollmentUnit,
): string | null {
  try {
    enrollDesign(unit, '');
    return null;
  } catch (error) {
    if (error instanceof SoloEnrollmentError) return error.message;
    throw error;
  }
}

/** Register each wizard pilot in the vault, in wizard order and naming. */
function registerPilots(input: SoloEnrollment): Map<string, string> {
  const repository = getPilotRepository();
  const vaultIds = new Map<string, string>();
  input.selectedPilots.forEach((pilot, index) => {
    const result = repository.create(
      wizardPilotOptions(wizardPilotName(index)),
    );
    if (!result.success || !result.id)
      throw new SoloEnrollmentError(
        `Failed to register ${pilot.name} in the pilot vault: ${
          result.error ?? 'no id returned'
        }`,
      );
    vaultIds.set(pilot.id, result.id);
  });
  return vaultIds;
}

function rosterPilot(
  pilotId: string,
  index: number,
  hireDate: string,
  assignments: PilotAssignments,
  limits: Readonly<Record<string, IUnitMaxState>>,
  reserveTrade: CampaignPersonnelRole | undefined,
): SerializedCampaignRosterEntry {
  const assignedUnitId = getAssignedUnitIdForPilot({ ...assignments }, pilotId);
  return {
    ...initialRosterPilotEntry(
      pilotId,
      wizardPilotName(index),
      hireDate,
      assignedUnitId === undefined
        ? reserveTrade
        : limits[assignedUnitId]?.crewRole,
    ),
    ...(assignedUnitId === undefined ? {} : { assignedUnitId }),
  };
}

/**
 * Build the server-owned initial envelope for a new solo campaign.
 *
 * Runs only inside the caller's open transaction on the solo database, which
 * must then pass the result to `createSoloCampaign` with `input.selection`.
 * The envelope carries no house rules and no missions.
 */
export function buildSoloEnrollment(
  campaignId: string,
  input: SoloEnrollment,
): SerializedCampaign {
  const db = soloDatabase();
  if (!db.inTransaction)
    throw new SoloEnrollmentError(
      'Solo enrollment needs the campaign creation transaction.',
    );
  const id = soloRequestIdSchema.parse(campaignId);
  const enrollment = soloEnrollmentSchema.parse(input);
  const localAssignments = resolveAssignments(enrollment);
  // Resolve every design before any vault write.
  const designs = enrollment.selectedUnits.map((unit) =>
    enrollDesign(unit, entryAt(localAssignments, unit.id)),
  );
  const vaultIds = registerPilots(enrollment);
  const assignments: Record<string, string> = {};
  for (const [unitId, localId] of Object.entries(localAssignments))
    assignments[unitId] = vaultIds.get(localId)!;

  const created = createCampaign(
    enrollment.name.trim(),
    // A force that names no House or Clan keeps its type as the faction id.
    enrollment.homeFaction ?? enrollment.campaignType,
    {
      ...applyPreset(enrollment.selectedPreset, enrollment.campaignType),
      soloDailyCosts: true,
      soloDayChecks: true,
      soloDayCare: true,
    },
    enrollment.campaignType,
    campaignDateFrom(enrollment.startDate ?? DEFAULT_CAMPAIGN_START),
  );
  const description = enrollment.description.trim();
  const unitIds = designs.map(({ unit }) => unit.unitId);
  const force = createCampaignRootForce({
    id: created.rootForceId,
    name: created.name,
    unitIds,
    createdAt: created.createdAt,
    updatedAt: created.updatedAt,
  });
  const unitMaxStates = Object.fromEntries(
    designs.map(({ maxState }) => [maxState.unitId, maxState]),
  );
  const hireDate = created.currentDate.toISOString();
  const pilots = [...vaultIds.values()].map((pilotId, index) =>
    rosterPilot(
      pilotId,
      index,
      hireDate,
      assignments,
      unitMaxStates,
      enrollment.selectedPilots[index]?.trade,
    ),
  );
  const campaign = openSoloUnitMarket(
    initializePersonnelMarket({
      ...created,
      id,
      activePreset: enrollment.selectedPreset,
      ...(description ? { description } : {}),
      forces: new Map([[force.id, force]]),
      unitMaxStates,
    }),
    {
      entries: pilots.map(deserializeRosterEntry),
      pilots: buildPilotLookup(
        pilots.flatMap(
          ({ pilotId }) => getPilotRepository().getById(pilotId) ?? [],
        ),
      ),
    },
  );
  const hostInstanceId = getOrCreateHostInstanceId(db);
  const envelope = buildSerializedCampaign(
    campaign,
    hostInstanceId,
    0,
    {
      campaignId: id,
      units: designs.map(({ unit }) => ({
        ...unit,
        pilotId: assignments[unit.unitId],
      })),
      pilots,
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
    { instanceId: hostInstanceId },
  );
  if (envelope.body.houseRules !== undefined || envelope.body.missions.length)
    throw new SoloEnrollmentError(
      'Enrollment must start without rules or missions.',
    );
  return envelope;
}
