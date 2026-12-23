import type { IPilotOperationResult } from '@/services/pilots/PilotRepository';
import type {
  IPilot,
  IPilotAbilityDesignation,
  ICreatePilotOptions,
  IPilotIdentity,
  IPilotSkills,
  IPilotStatblock,
  ISPADesignation,
  PilotExperienceLevel,
} from '@/types/pilot';

export interface IPilotService {
  createPilot(options: ICreatePilotOptions): IPilotOperationResult;
  createFromTemplate(
    level: PilotExperienceLevel,
    identity: IPilotIdentity,
  ): IPilotOperationResult;
  createRandom(
    identity: IPilotIdentity,
    randomFn?: () => number,
    skills?: IPilotSkills,
  ): IPilotOperationResult;
  createStatblock(statblock: IPilotStatblock): IPilot;
  updatePilot(id: string, updates: Partial<IPilot>): IPilotOperationResult;
  deletePilot(id: string): IPilotOperationResult;
  getPilot(id: string): IPilot | null;
  listPilots(): readonly IPilot[];
  listActivePilots(): readonly IPilot[];
  improveGunnery(pilotId: string): IPilotOperationResult;
  improvePiloting(pilotId: string): IPilotOperationResult;
  canImproveGunnery(pilot: IPilot): {
    canImprove: boolean;
    cost: number | null;
  };
  canImprovePiloting(pilot: IPilot): {
    canImprove: boolean;
    cost: number | null;
  };
  awardMissionXp(
    pilotId: string,
    outcome: 'victory' | 'defeat' | 'draw',
    kills: number,
    bonuses?: { firstBlood?: boolean; higherBVOpponent?: boolean },
  ): IPilotOperationResult;
  applyWound(pilotId: string): IPilotOperationResult;
  healWounds(pilotId: string): IPilotOperationResult;
  purchaseSPA(
    pilotId: string,
    spaId: string,
    options?: { designation?: IPilotAbilityDesignation },
  ): IPilotOperationResult;
  removeSPA(pilotId: string, spaId: string): IPilotOperationResult;
  getPilotDesignation(
    pilot: IPilot,
    spaId: string,
  ): ISPADesignation | undefined;
  validatePilot(pilot: Partial<IPilot>): string[];
}
