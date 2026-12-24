/**
 * Pilot Creation Wizard - Types, Constants & Utilities
 *
 * Shared type definitions, constants, and utility functions
 * used across wizard step components.
 */

import type { AppIconName } from '@/components/ui/AppIcon';

import {
  PilotExperienceLevel,
  IPilotIdentity,
  IPilotSkills,
  DEFAULT_PILOT_SKILLS,
  GUNNERY_IMPROVEMENT_COSTS,
  PILOTING_IMPROVEMENT_COSTS,
} from '@/types/pilot';

// =============================================================================
// Types
// =============================================================================

export type CreationMode = 'template' | 'custom' | 'random' | 'statblock';
export type WizardStep = 'mode' | 'identity' | 'skills' | 'review';

export interface WizardState {
  mode: CreationMode | null;
  identity: IPilotIdentity;
  templateLevel: PilotExperienceLevel;
  customSkills: IPilotSkills;
  randomSkills: IPilotSkills | null;
  statblockSkills: IPilotSkills;
}

export interface PilotCreationWizardProps {
  /** Whether the wizard is open */
  isOpen: boolean;
  /** Called when the wizard is closed */
  onClose: () => void;
  /** Owns closing/navigation after success; null identifies a temporary statblock. */
  onCreated?: (pilotId: string | null) => void;
}

// =============================================================================
// Constants
// =============================================================================

export const INITIAL_STATE: WizardState = {
  mode: null,
  identity: { name: '' },
  templateLevel: PilotExperienceLevel.Regular,
  customSkills: { ...DEFAULT_PILOT_SKILLS },
  randomSkills: null,
  statblockSkills: { ...DEFAULT_PILOT_SKILLS },
};

export const MODE_INFO: Record<
  CreationMode,
  { title: string; description: string; icon: AppIconName }
> = {
  template: {
    title: 'Template',
    description:
      'Quick creation using experience level presets. Perfect for starting campaigns.',
    icon: 'document',
  },
  custom: {
    title: 'Custom',
    description:
      'Build your pilot from scratch with point-buy skill allocation.',
    icon: 'customizer',
  },
  random: {
    title: 'Random',
    description: 'Generate a pilot with randomized skills. Let fate decide.',
    icon: 'roll',
  },
  statblock: {
    title: 'Statblock',
    description:
      'Quick NPC creation without persistence. For one-off encounters.',
    icon: 'quick',
  },
};

// =============================================================================
// Utility Functions
// =============================================================================

export function generateRandomSkills(): IPilotSkills {
  // Generate skills with weighted distribution (Regular is most common)
  const roll = Math.random();
  let gunnery: number;
  let piloting: number;

  if (roll < 0.1) {
    // 10% Elite
    gunnery = 2 + Math.floor(Math.random() * 2); // 2-3
    piloting = 3 + Math.floor(Math.random() * 2); // 3-4
  } else if (roll < 0.35) {
    // 25% Veteran
    gunnery = 3 + Math.floor(Math.random() * 2); // 3-4
    piloting = 4 + Math.floor(Math.random() * 2); // 4-5
  } else if (roll < 0.75) {
    // 40% Regular
    gunnery = 4 + Math.floor(Math.random() * 2); // 4-5
    piloting = 5 + Math.floor(Math.random() * 2); // 5-6
  } else {
    // 25% Green
    gunnery = 5 + Math.floor(Math.random() * 2); // 5-6
    piloting = 6 + Math.floor(Math.random() * 2); // 6-7
  }

  return { gunnery, piloting };
}

export function calculatePointCost(skills: IPilotSkills): number {
  // Calculate total "points spent" improving from baseline 4/5
  let cost = 0;

  // Gunnery improvements from 4
  for (let i = DEFAULT_PILOT_SKILLS.gunnery; i > skills.gunnery; i--) {
    cost += GUNNERY_IMPROVEMENT_COSTS[i] || 0;
  }

  // Piloting improvements from 5
  for (let i = DEFAULT_PILOT_SKILLS.piloting; i > skills.piloting; i--) {
    cost += PILOTING_IMPROVEMENT_COSTS[i] || 0;
  }

  return cost;
}
