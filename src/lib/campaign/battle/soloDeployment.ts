/**
 * Read the selected campaign force and attach each instance's condition.
 * No display value can overwrite a construction, pilot or journal identity.
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { ISoloSource } from '@/lib/campaign/authority/soloAuthority';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameUnit } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import { buildPreparedBattleData } from '@/components/gameplay/pages/preBattleSessionBuilder';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { prepareFastForwardDesigns } from '@/lib/campaign/fastForward/fastForwardDesigns';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import {
  admitCampaignLaunch,
  readyCanonicalCatalog,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  projectReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { sameAssignedDesignIdentity } from '@/types/campaign/AssignedDesign';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { GameSide } from '@/types/gameplay';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { hashState } from '@/utils/events/hashUtils';

import type { ICampaignBattleInput } from './campaignBattle';

function assignedSlots(force: IForce) {
  const slots = force.assignments.filter((slot) => slot.unitId);
  if (!slots.length)
    throw new Error('An encounter force has no assigned units');
  return slots;
}

function assignedPilots(player: IForce, opponent: IForce): IPilot[] {
  const pilots = new Map<string, IPilot>();
  for (const slot of [...assignedSlots(player), ...assignedSlots(opponent)]) {
    const pilot = slot.pilotId && getPilotRepository().getById(slot.pilotId);
    if (!pilot || pilots.has(pilot.id))
      throw new Error('Missing or duplicate pilot assignment');
    pilots.set(pilot.id, pilot);
  }
  return [...pilots.values()];
}

function playerRoster(source: ISoloSource, forceId: string, force: IForce) {
  const { record, journalState } = source;
  const { body, campaignId } = record;
  const roster = body.rosterProjection;
  if (!roster || roster.campaignId !== campaignId)
    throw new Error('Missing campaign roster');
  const projection = authoritativeStateFromSerializedCampaign(record);
  const members = projection.forceUnits?.[forceId];
  const groups = body.forces.filter(([id]) => id === forceId);
  const slots = assignedSlots(force);
  if (
    groups.length !== 1 ||
    groups[0][1].id !== forceId ||
    !members ||
    members.length !== slots.length ||
    new Set(slots.map((slot) => slot.rosterUnitId)).size !== members.length ||
    (journalState &&
      hashState(members) !==
        hashState(journalState.forceUnits?.[forceId] ?? null))
  )
    throw new Error('Campaign force membership changed');
  const authority = projectReadinessAuthority(
    journalState ? { kind: 'journal' } : { kind: 'snapshot' },
    journalState?.rosterUnits,
  );
  return slots.map((slot) => {
    const unitId = slot.rosterUnitId;
    const matches = roster.units.filter((unit) => unit.unitId === unitId);
    if (
      slot.campaignId !== campaignId ||
      !unitId ||
      !members.includes(unitId) ||
      matches.length !== 1
    )
      throw new Error(
        'The force must name each original campaign unit exactly once',
      );
    const unit = matches[0];
    if (
      !slot.unitId ||
      !unit.unitRef ||
      !sameNormalizedUnitIdentity(slot.unitId, unit.unitRef)
    )
      throw new Error('The roster design and force do not match');
    if (journalState) {
      const current = journalState.rosterUnits[unitId];
      if (!current || !sameAssignedDesignIdentity(unit, current))
        throw new Error('Authoritative roster design changed');
    }
    const pilots = roster.pilots.filter(
      (pilot) => pilot.pilotId === slot.pilotId,
    );
    const pilot = pilots[0];
    if (
      pilots.length !== 1 ||
      unit.pilotId !== pilot.pilotId ||
      pilot.assignedUnitId !== unitId ||
      (pilot.unitRef !== undefined &&
        !sameNormalizedUnitIdentity(pilot.unitRef, unit.unitRef))
    )
      throw new Error('The assigned pilot does not match the campaign roster');
    const state = body.unitCombatStates[unitId];
    if (state !== undefined && state?.unitId !== unitId)
      throw new Error('Invalid unit combat condition');
    const readiness = selectUnitReadiness({
      unit,
      pilot,
      campaign: body,
      authority,
    });
    if (readiness.status === 'blocked')
      throw new Error(
        readiness.reasons.find((reason) => reason.severity === 'blocker')
          ?.message ?? 'Unit cannot deploy',
      );
    if (state === undefined) {
      if (readiness.readiness !== 'Ready')
        throw new Error('Missing unit combat condition');
      // The roster digest binds this absence, the pilot and the assigned
      // design digest. Resolve full condition only from that prepared copy.
      return { unit, pilot, state: null };
    }
    if (
      deriveRosterReadiness(state, body.unitMaxStates?.[unitId]) ===
        'Destroyed' ||
      state.destroyedLocations.length ||
      state.destroyedComponents.length
    )
      throw new Error(
        'This unit has destroyed locations or components that cannot be deployed',
      );
    return { unit, pilot, state };
  });
}

function firstDeployment(unitId: string, design: IAdaptedUnit | undefined) {
  if (!design) throw new Error('Missing assigned campaign construction');
  const limits = unitMaxStateFromAdapted(unitId, design);
  return createInitialCombatState({
    unitId,
    armorPerLocation: limits.maxArmorPerLocation,
    structurePerLocation: limits.maxStructurePerLocation,
    ammoPerBin: limits.maxAmmoPerBin,
  });
}

interface ISoloDeploymentPlan {
  readonly rosterDigest: string;
  readonly rosterIds: ReadonlySet<string>;
  readonly pilotIds: ReadonlySet<string>;
  prepare(): Promise<ICampaignBattleInput['deployment']>;
}

export function readSoloDeployment(
  source: ISoloSource,
  encounter: IEncounter,
  forceId: string,
): ISoloDeploymentPlan {
  const { campaignId } = source.record;
  const repository = getForceRepository();
  const playerForce =
    encounter.playerForce &&
    repository.getForceById(encounter.playerForce.forceId);
  const opponentForce =
    encounter.opponentForce &&
    repository.getForceById(encounter.opponentForce.forceId);
  if (!playerForce || !opponentForce || playerForce.id === opponentForce.id)
    throw new Error('An encounter needs two distinct, persisted forces');
  const roster = playerRoster(source, forceId, playerForce);
  const pilots = assignedPilots(playerForce, opponentForce);
  const selectedUnits = roster.map((entry) => entry.unit);
  // New solo units must have a verified bound construction. No fallback to
  // the latest library or catalog copy can be admitted here.
  const designs = prepareFastForwardDesigns(
    campaignId,
    selectedUnits,
    readyCanonicalCatalog([]),
    true,
  );
  const digests = selectedUnits.map((unit) => {
    const copy = designs.readCampaignDesign(unit);
    if (copy.kind !== 'bound')
      throw new Error('Missing assigned campaign construction');
    return copy.digest;
  });
  const verdict = admitCampaignLaunch({
    snapshot: {
      campaignId,
      catalog: designs.catalog,
      assignedDesigns: designs.assignedDesigns,
    },
    expected: { campaignId },
    selectedUnits,
  });
  if (!verdict.admitted) throw new Error(verdict.blocker.message);

  // Reserve pilots belong to this campaign even when their unit is absent
  // from the selected force. An opponent must have an independent identity.
  const campaignPilots = new Set(
    source.record.body.rosterProjection?.pilots.map((pilot) => pilot.pilotId),
  );
  for (const id of Object.keys(source.journalState?.pilots ?? {}))
    campaignPilots.add(id);
  const opponents = new Map(
    assignedSlots(opponentForce).map((slot) => {
      if (slot.campaignId || slot.rosterUnitId || !slot.unitId)
        throw new Error('An opponent cannot claim a campaign unit');
      if (slot.pilotId && campaignPilots.has(slot.pilotId))
        throw new Error('An opponent cannot claim a campaign pilot');
      const design = getNodeCanonicalUnitService().getByIdSync(slot.unitId, {
        strict: true,
      });
      if (!design) throw new Error('Opponent construction is unavailable');
      return [slot.unitId, design] as const;
    }),
  );
  const rosterDigest = hashState({
    campaignId,
    forceId,
    roster,
    digests,
    opponents: [...opponents],
    playerForce,
    opponentForce,
    pilots,
  });
  return {
    rosterDigest,
    rosterIds: new Set(selectedUnits.map((unit) => unit.unitId)),
    pilotIds: new Set(pilots.map((pilot) => pilot.id)),
    async prepare(): Promise<ICampaignBattleInput['deployment']> {
      const prepared = await buildPreparedBattleData({
        playerForce,
        opponentForce,
        pilots,
        campaignRoster: selectedUnits,
        readCampaignDesign: designs.readCampaignDesign,
        adaptUnbound: async (id, options) => {
          const design = opponents.get(id);
          if (!design) throw new Error('Unreviewed opponent construction');
          return adaptUnitFromData(design, options);
        },
      });
      const gameUnits = prepared.gameUnits.map((unit): IGameUnit => {
        if (unit.side !== GameSide.Player) return unit;
        const entry = prepared.unitManifest[unit.id];
        const instance =
          entry &&
          'rosterUnitId' in entry &&
          roster.find((item) => item.unit.unitId === entry.rosterUnitId);
        if (!instance) throw new Error('Missing deployment identity');
        const { pilot } = instance;
        const state =
          instance.state ??
          firstDeployment(
            instance.unit.unitId,
            prepared.playerAdapted.find((design) => design.id === unit.id),
          );
        return {
          ...unit,
          campaignCondition: {
            pilotWounds: pilot.wounds,
            heat: state.heatEnd,
            armor: state.currentArmorPerLocation,
            structure: state.currentStructurePerLocation,
            ammo: state.ammoRemaining,
          },
        };
      });
      const { playerAdapted, opponentAdapted, unitManifest } = prepared;
      return {
        playerAdapted,
        opponentAdapted,
        unitManifest,
        gameUnits,
        forceId,
        opponentForceId: opponentForce.id,
      };
    },
  };
}
