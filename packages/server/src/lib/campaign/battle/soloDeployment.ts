/**
 * Read the selected campaign force and attach each instance's condition.
 * No display value can overwrite a construction, pilot or journal identity.
 */
import type { ISoloSource } from '@/lib/campaign/authority/soloAuthority';
import type { CampaignType } from '@/types/campaign/CampaignType';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameUnit } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  battleCondition,
  namedSeatSkills,
  unitCrewFatigue,
} from '@/lib/campaign/battle/battleCondition';
import { storedBombs } from '@/lib/campaign/battle/bombStores';
import { learnSeats } from '@/lib/campaign/battle/learnSeats';
import {
  selectSoloUnitReadiness,
  soloDeploymentBlocker,
} from '@/lib/campaign/battle/soloUnitReadiness';
import { prepareFastForwardDesigns } from '@/lib/campaign/fastForward/fastForwardDesigns';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { battleToughness } from '@/lib/campaign/personnel/toughness';
import {
  fightingCrew,
  withCrewSkills,
} from '@/lib/campaign/personnel/vehicleCrew';
import {
  admitCampaignLaunch,
  readyCanonicalCatalog,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { projectReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import {
  hydrateEncounter,
  type IEncounterWithForces,
} from '@/services/encounter/encounterHydration';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { sameAssignedDesignIdentity } from '@/types/campaign/AssignedDesign';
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

function playerRoster(
  source: ISoloSource,
  forceId: string,
  force: IForce,
  selected?: readonly string[],
) {
  const { record, journalState } = source;
  const { body, campaignId } = record;
  const roster = body.rosterProjection;
  if (!roster || roster.campaignId !== campaignId)
    throw new Error('Missing campaign roster');
  const projection = authoritativeStateFromSerializedCampaign(record);
  const members = projection.forceUnits?.[forceId];
  const groups = body.forces.filter(([id]) => id === forceId);
  const slots = assignedSlots(force);
  const requested = new Set(selected ?? members);
  const [group, ...otherGroups] = groups;
  if (
    !group ||
    otherGroups.length > 0 ||
    group[1].id !== forceId ||
    !members ||
    requested.size !== slots.length ||
    new Set(slots.map((slot) => slot.rosterUnitId)).size !== requested.size ||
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
    const [unit, ...otherUnits] = matches;
    if (
      slot.campaignId !== campaignId ||
      !unitId ||
      !members.includes(unitId) ||
      !requested.has(unitId) ||
      !unit ||
      otherUnits.length > 0
    )
      throw new Error(
        'The force must name each original campaign unit exactly once',
      );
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
    const [pilot, ...otherPilots] = pilots;
    if (!pilot || otherPilots.length > 0 || unit.pilotId !== pilot.pilotId)
      throw new Error('The assigned pilot does not match the campaign roster');
    // The desk shows the same verdict, so it never offers a refused unit.
    const blocker = soloDeploymentBlocker(
      selectSoloUnitReadiness({ unit, pilot, campaign: body, authority }),
    );
    if (blocker) throw new Error(blocker);
    // The roster digest binds an absent condition, the pilot and the assigned
    // design digest. Resolve full condition only from that prepared copy.
    return { unit, pilot, state: body.unitCombatStates[unitId] ?? null };
  });
}

interface ISoloDeploymentPlan {
  readonly rosterDigest: string;
  readonly staging: {
    readonly playerForceId: string;
    readonly opponentForceId: string;
    readonly opponentIds: string[];
    readonly opponents: string[];
  };
  readonly rosterIds: ReadonlySet<string>;
  readonly pilotIds: ReadonlySet<string>;
  prepare(): Promise<ICampaignBattleInput['deployment']>;
}

export function readSoloDeployment(
  source: ISoloSource,
  input: IEncounter | IEncounterWithForces,
  forceId: string,
  selected?: readonly string[],
): ISoloDeploymentPlan {
  const { campaignId } = source.record;
  const { encounter, playerForce, opponentForce } =
    'encounter' in input ? input : hydrateEncounter(input);
  if (!playerForce || !opponentForce || playerForce.id === opponentForce.id)
    throw new Error('An encounter needs two distinct, persisted forces');
  const roster = playerRoster(source, forceId, playerForce, selected);
  const selectedUnits = roster.map((entry) => entry.unit);
  const people = (source.record.body.rosterProjection?.pilots ?? []).map(
    deserializeRosterEntry,
  );
  learnSeats(campaignId, selectedUnits, source.record.body.unitMaxStates);
  const repository = getPilotRepository();
  const crew = selectedUnits.flatMap((unit) => fightingCrew(unit, people));
  // A unit fights with its crew's skills, in its own trade.
  const pilots = withCrewSkills(
    assignedPilots(playerForce, opponentForce),
    selectedUnits,
    source.record.body.unitMaxStates,
    people,
    source.record.body.options,
    (id) => repository.getById(id),
  );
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
  const opponentSlots = assignedSlots(opponentForce);
  const opponents = new Map(
    opponentSlots.map((slot) => {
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
    // Only a crewed unit has these, so other digests stay as they were.
    ...(crew.length > 0 && { crew }),
  });
  return {
    rosterDigest,
    staging: {
      playerForceId: playerForce.id,
      opponentForceId: opponentForce.id,
      opponentIds: opponentSlots.map((slot) => slot.pilotId!),
      opponents: opponentSlots.map((slot) => slot.unitId!),
    },
    rosterIds: new Set(selectedUnits.map((unit) => unit.unitId)),
    pilotIds: new Set(pilots.map((pilot) => pilot.id)),
    async prepare(): Promise<ICampaignBattleInput['deployment']> {
      const prepared = await buildPreparedBattleData({
        playerForce,
        opponentForce,
        pilots,
        campaignRoster: selectedUnits,
        readCampaignDesign: designs.readCampaignDesign,
        optionalRules: encounter.optionalRules,
        aboard: encounter.mapConfig.aboard,
        adaptUnbound: async (id, options) => {
          const design = opponents.get(id);
          if (!design) throw new Error('Unreviewed opponent construction');
          return adaptUnitFromData(design, options);
        },
      });
      const fatigue = {
        campaign: {
          ...source.record.body,
          campaignType: source.record.body.campaignType as CampaignType,
        },
        // As stored: in `pilots` a driver has the crew's skills.
        crew: [
          ...pilots.flatMap(({ id }) => repository.getById(id) ?? []),
          ...crew.flatMap(({ pilotId }) => repository.getById(pilotId) ?? []),
        ],
      };
      const adapted = [...prepared.playerAdapted, ...prepared.opponentAdapted];
      const tired = (
        unit: IGameUnit,
        instance?: (typeof roster)[number],
      ): IGameUnit => {
        const crewFatigue = unitCrewFatigue(
          fatigue,
          instance?.unit,
          instance && deserializeRosterEntry(instance.pilot),
          people,
          adapted.find(({ id }) => id === unit.id)?.crewSlots,
        );
        return crewFatigue ? { ...unit, crewFatigue } : unit;
      };
      const bombs = storedBombs(source.record.body);
      const gameUnits = prepared.gameUnits.map((unit): IGameUnit => {
        if (unit.side !== GameSide.Player) return tired(unit);
        const entry = prepared.unitManifest[unit.id];
        const instance =
          entry &&
          'rosterUnitId' in entry &&
          roster.find((item) => item.unit.unitId === entry.rosterUnitId);
        if (!instance) throw new Error('Missing deployment identity');
        const design = prepared.playerAdapted.find(({ id }) => id === unit.id);
        if (!design) throw new Error('Missing assigned campaign construction');
        const { state } = instance;
        // The Solo clock cools machines, so heat left on the record is real.
        return {
          ...tired(unit, instance),
          ...namedSeatSkills(fatigue, instance.unit, people),
          ...battleToughness(source.record.body, instance.pilot.pilotId),
          campaignCondition: battleCondition(design, {
            name: unit.name,
            state,
            pilotWounds: instance.pilot.wounds,
            heat: state?.heatEnd,
            bombs,
          }),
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
