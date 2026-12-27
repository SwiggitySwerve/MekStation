import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

/** Stores a persistent MechWarrior with default skills and returns the id. */
export function newPilot(name: string): string {
  return getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: DEFAULT_PILOT_SKILLS,
    startingXp: 0,
    rank: 'MechWarrior',
  }).id!;
}
