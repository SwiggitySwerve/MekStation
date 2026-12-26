import {
  campaignSkillUpgradeCost,
  type CampaignSkillTerms,
} from '@/lib/campaign/progression/combatSkillUpgrade';
import { spaOfferRefusal } from '@/lib/spa';
import { pickRandomSPA } from '@/lib/spa/random';
import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { pilotNotFound } from '@/services/pilots/PilotRepository.types';
import {
  type IPilot,
  type IPilotWithHistory,
  type IPilotAbilityDesignation,
  type ICreatePilotOptions,
  type IPilotIdentity,
  type IPilotSkills,
  PilotType,
  PilotStatus,
  PilotExperienceLevel,
  PILOT_TEMPLATES,
  getGunneryImprovementCost,
  getPilotingImprovementCost,
  validatePilotSkills,
} from '@/types/pilot';

import {
  getPilotRepository,
  type IPilotOperationResult,
  PilotErrorCode,
} from './PilotRepository';
import { purchasePilotSPA, removePilotSPA } from './PilotService.spa';

interface ISkillImprovement {
  readonly canImprove: boolean;
  readonly cost: number | null;
}

export class PilotService {
  private repo = getPilotRepository();
  /** Each create takes a random id unless the caller names the new pilot. */
  createPilot = (
    options: ICreatePilotOptions,
    id?: string,
  ): IPilotOperationResult => {
    const errors = this.validateCreateOptions(options);
    if (errors.length > 0) {
      return {
        success: false,
        error: errors.join('; '),
        errorCode: PilotErrorCode.ValidationError,
      };
    }
    return this.repo.create(options, id);
  };
  createFromTemplate = (
    level: PilotExperienceLevel,
    identity: IPilotIdentity,
    id?: string,
  ): IPilotOperationResult => {
    const template = PILOT_TEMPLATES[level];
    return this.repo.create(
      {
        identity,
        type: PilotType.Persistent,
        skills: template.skills,
        startingXp: template.startingXp,
        rank: this.getRankForLevel(level),
      },
      id,
    );
  };
  createRandom = (
    identity: IPilotIdentity,
    randomFn: () => number = Math.random,
    skills?: IPilotSkills,
    id?: string,
  ): IPilotOperationResult => {
    if (skills !== undefined) {
      const errors = validatePilotSkills(skills);
      if (errors.length > 0) {
        return {
          success: false,
          error: errors.join('; '),
          errorCode: PilotErrorCode.ValidationError,
        };
      }
    }
    const resolvedSkills = skills ?? {
      gunnery: this.rollSkill(),
      piloting: this.rollSkill(),
    };
    const hasAbility = randomFn() < 0.2;
    const spa = hasAbility ? pickRandomSPA(randomFn) : null;
    const abilityIds = spa ? [spa.id] : undefined;
    return this.repo.create(
      {
        identity,
        type: PilotType.Persistent,
        skills: resolvedSkills,
        startingXp: 0,
        abilityIds,
      },
      id,
    );
  };
  updatePilot = (
    id: string,
    updates: Partial<IPilot>,
  ): IPilotOperationResult => {
    return this.repo.update(id, updates);
  };
  deletePilot = (id: string): IPilotOperationResult => {
    return this.repo.delete(id);
  };
  getPilot = (id: string): IPilotWithHistory | null => {
    return this.repo.getById(id);
  };
  listPilots = (): readonly IPilot[] => {
    return this.repo.list();
  };
  listActivePilots = (): readonly IPilot[] => {
    return this.repo.listByStatus(PilotStatus.Active);
  };
  canImproveGunnery = (
    pilot: IPilot,
    terms?: CampaignSkillTerms,
  ): ISkillImprovement => this.canImprove('gunnery', pilot, terms);
  canImprovePiloting = (
    pilot: IPilot,
    terms?: CampaignSkillTerms,
  ): ISkillImprovement => this.canImprove('piloting', pilot, terms);
  improveGunnery = (
    pilotId: string,
    terms?: CampaignSkillTerms,
  ): IPilotOperationResult => this.improve('gunnery', pilotId, terms);
  improvePiloting = (
    pilotId: string,
    terms?: CampaignSkillTerms,
  ): IPilotOperationResult => this.improve('piloting', pilotId, terms);
  /** A pilot serving in a campaign (`terms`) pays the campaign's price. */
  private canImprove(
    skill: keyof IPilotSkills,
    pilot: IPilot,
    terms?: CampaignSkillTerms,
  ): ISkillImprovement {
    const rating = pilot.skills[skill];
    const cost = terms
      ? (campaignSkillUpgradeCost(skill, rating, terms) ?? null)
      : skill === 'gunnery'
        ? getGunneryImprovementCost(rating)
        : getPilotingImprovementCost(rating);
    return {
      canImprove: cost !== null && (pilot.career?.xp ?? 0) >= cost,
      cost,
    };
  }
  /** Take the experience, then lower the rating; a failed save gives it back. */
  private improve(
    skill: keyof IPilotSkills,
    pilotId: string,
    terms?: CampaignSkillTerms,
  ): IPilotOperationResult {
    const pilot = this.repo.getById(pilotId);
    if (!pilot) return pilotNotFound(pilotId);
    const { canImprove, cost } = this.canImprove(skill, pilot, terms);
    if (cost === null) {
      return {
        success: false,
        error: `${skill === 'gunnery' ? 'Gunnery' : 'Piloting'} is already at maximum (1)`,
        errorCode: PilotErrorCode.ValidationError,
      };
    }
    if (!canImprove) {
      return {
        success: false,
        error: `Insufficient XP. Need ${cost}, have ${pilot.career?.xp || 0}`,
        errorCode: PilotErrorCode.InsufficientXp,
      };
    }
    const spent = this.repo.spendXp(pilotId, cost);
    if (!spent.success) return spent;
    const saved = this.repo.update(pilotId, {
      skills: { ...pilot.skills, [skill]: pilot.skills[skill] - 1 },
    });
    if (!saved.success) this.repo.refundXp(pilotId, cost);
    return saved;
  }
  purchaseSPA = (
    pilotId: string,
    spaId: string,
    options?: { designation?: IPilotAbilityDesignation },
  ): IPilotOperationResult => {
    return purchasePilotSPA(this.repo, pilotId, spaId, options);
  };
  removeSPA = (pilotId: string, spaId: string): IPilotOperationResult => {
    return removePilotSPA(this.repo, pilotId, spaId);
  };
  private validateCreateOptions(options: ICreatePilotOptions): string[] {
    const errors: string[] = [];
    if (!options.identity.name || options.identity.name.trim().length === 0) {
      errors.push('Pilot name is required');
    }
    for (const abilityId of options.abilityIds ?? []) {
      const refusal = spaOfferRefusal(abilityId);
      if (refusal) errors.push(refusal);
    }
    if (options.skills) errors.push(...validatePilotSkills(options.skills));
    return errors;
  }
  private rollSkill(): number {
    const roll = Math.random();
    if (roll < 0.1) return 3; // 10% veteran
    if (roll < 0.3) return 6; // 20% untrained
    if (roll < 0.6) return 5; // 30% green
    return 4; // 40% regular
  }
  private getRankForLevel(level: PilotExperienceLevel): string {
    switch (level) {
      case PilotExperienceLevel.Green:
        return 'Cadet';
      case PilotExperienceLevel.Regular:
        return 'MechWarrior';
      case PilotExperienceLevel.Veteran:
        return 'Sergeant';
      case PilotExperienceLevel.Elite:
        return 'Lieutenant';
    }
  }
}
const pilotServiceFactory: SingletonFactory<PilotService> = createSingleton(
  (): PilotService => new PilotService(),
);
export function getPilotService(): PilotService {
  return pilotServiceFactory.get();
}
export function resetPilotService(): void {
  pilotServiceFactory.reset();
}
