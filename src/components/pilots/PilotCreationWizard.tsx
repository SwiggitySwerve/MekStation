/**
 * Pilot Creation Wizard
 *
 * Multi-step wizard for creating pilots with 4 modes:
 * - Template: Quick creation using experience level presets
 * - Custom: Point-buy skill configuration
 * - Random: Randomly generated skills
 * - Statblock: Quick NPC creation (no persistence)
 */

import React from 'react';

import { IconButton, Notice, StepIndicator } from '@/components/ui';
import { ModalOverlay } from '@/components/ui/ModalOverlay';

import { PilotCreationWizardContent } from './wizard/PilotCreationWizardContent';
import { PilotCreationWizardFooter } from './wizard/PilotCreationWizardFooter';
import { usePilotCreationWizardState } from './wizard/usePilotCreationWizardState';
import {
  type PilotCreationWizardProps,
  type WizardStep,
} from './wizard/WizardTypes';

const WIZARD_STEPS: readonly { id: WizardStep; label: string }[] = [
  { id: 'mode', label: 'Mode' },
  { id: 'identity', label: 'Identity' },
  { id: 'skills', label: 'Skills' },
  { id: 'review', label: 'Review' },
];

export function PilotCreationWizard({
  isOpen,
  onClose,
  onCreated,
}: PilotCreationWizardProps): React.ReactElement | null {
  const wizard = usePilotCreationWizardState({ isOpen, onClose, onCreated });

  // A statblock pilot takes its skills as entered, so it has no Skills step.
  const visibleSteps = WIZARD_STEPS.filter(
    (step) => step.id !== 'skills' || wizard.state.mode !== 'statblock',
  );

  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      preventClose={wizard.isLoading}
      className="max-h-[85vh] w-full overflow-hidden sm:w-[560px]"
    >
      {/* Bounded so that the footer stays above the phone bar. */}
      <div className="flex max-h-[85vh] flex-col max-md:max-h-[calc(100vh-10rem)]">
        <div className="border-border-theme-subtle bg-surface-deep/50 flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="text-text-theme-primary text-lg font-bold">
              Create Pilot
            </h2>
            <p className="text-text-theme-secondary text-sm">
              MechWarrior personnel record
            </p>
          </div>
          <IconButton
            icon="close"
            label="Close"
            onClick={onClose}
            disabled={wizard.isLoading}
          />
        </div>

        <div className="bg-surface-base px-6 pt-4 pb-4">
          <StepIndicator
            steps={visibleSteps.map((step) => step.label)}
            current={visibleSteps.findIndex(
              (step) => step.id === wizard.currentStep,
            )}
          />
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          <PilotCreationWizardContent
            currentSkills={wizard.currentSkills}
            currentStep={wizard.currentStep}
            state={wizard.state}
            onCustomSkillChange={wizard.handleCustomSkillChange}
            onIdentityChange={wizard.handleIdentityChange}
            onModeSelect={wizard.handleModeSelect}
            onReroll={wizard.handleReroll}
            onStatblockSkillChange={wizard.handleStatblockSkillChange}
            onTemplateLevelChange={wizard.handleTemplateLevelChange}
          />

          <Notice className="mt-4">{wizard.error}</Notice>
        </div>

        <PilotCreationWizardFooter
          blockedReason={wizard.blockedReason}
          currentStep={wizard.currentStep}
          isLoading={wizard.isLoading}
          hasCreationFailed={wizard.hasCreationFailed}
          onBack={wizard.handleBack}
          onClose={onClose}
          onCreate={wizard.handleCreate}
          onNext={wizard.handleNext}
        />
      </div>
    </ModalOverlay>
  );
}
