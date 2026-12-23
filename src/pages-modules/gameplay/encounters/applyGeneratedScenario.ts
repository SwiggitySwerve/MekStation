/**
 * Puts a generated scenario on an encounter: its opposing units and pilots
 * become a saved force, and its map becomes the encounter's map size and
 * terrain. The encounter's victory conditions stay as the player set them.
 */
import type { PilotStore } from '@/stores/usePilotStore';
import type { IUpdateEncounterInput } from '@/types/encounter';
import type { IGeneratedScenario } from '@/types/scenario';

import { type Faction, FACTION_NAMES } from '@/constants/scenario/rats';
import { createAssignedForceWithUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.rest';
import { ForceType, getDefaultSlotCount } from '@/types/force';
import { PilotType } from '@/types/pilot';

import { generatedEncounterMap } from './generatedEncounterMap';

/** Smallest first; the opponent takes the first one with a slot per unit. */
const FORCE_SIZES = [
  ForceType.Lance,
  ForceType.Star,
  ForceType.Level_II,
  ForceType.Company,
  ForceType.Battalion,
];

export async function applyGeneratedScenario({
  encounterName,
  scenario,
  createPilot,
  updateEncounter,
}: {
  readonly encounterName: string;
  readonly scenario: IGeneratedScenario;
  readonly createPilot: PilotStore['createPilot'];
  readonly updateEncounter: (input: IUpdateEncounterInput) => Promise<boolean>;
}): Promise<void> {
  const { opFor, mapPreset } = scenario;
  const { faction } = opFor.metadata;
  const factionName = FACTION_NAMES[faction as Faction] ?? faction;

  const units = [];
  for (const { sourceUnitId, pilot } of opFor.units) {
    const pilotRef = await createPilot({
      identity: { name: pilot.name, affiliation: factionName },
      type: PilotType.Persistent,
      skills: { gunnery: pilot.gunnery, piloting: pilot.piloting },
    });
    if (!pilotRef) throw new Error('Could not save the opposing pilots.');
    units.push({ unitRef: sourceUnitId, pilotRef });
  }

  const opponentForceId = await createAssignedForceWithUnits({
    name: `${factionName} - ${encounterName}`,
    forceType: FORCE_SIZES.find(
      (type) => getDefaultSlotCount(type) >= units.length,
    ),
    units,
    fetchImpl: fetch,
  });
  const updated = await updateEncounter({
    opponentForceId,
    mapConfig: generatedEncounterMap(mapPreset),
  });
  if (!updated) throw new Error('Could not update the encounter.');
}
