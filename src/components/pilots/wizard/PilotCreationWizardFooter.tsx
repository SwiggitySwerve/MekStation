import React from 'react';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { type WizardStep } from './WizardTypes';

interface PilotCreationWizardFooterProps {
  canProceed: boolean;
  currentStep: WizardStep;
  isLoading: boolean;
  hasCreationFailed: boolean;
  onBack: () => void;
  onClose: () => void;
  onCreate: () => void;
  onNext: () => void;
}

export function PilotCreationWizardFooter({
  canProceed,
  currentStep,
  isLoading,
  hasCreationFailed,
  onBack,
  onClose,
  onCreate,
  onNext,
}: PilotCreationWizardFooterProps): React.ReactElement {
  const backLabel = hasCreationFailed
    ? 'Return to roster'
    : currentStep === 'mode'
      ? 'Cancel'
      : 'Back';
  const handleBackClick =
    hasCreationFailed || currentStep === 'mode' ? onClose : onBack;

  return (
    <div className="border-border-theme-subtle bg-surface-deep/50 flex items-center justify-between border-t px-6 py-4">
      <Button variant="ghost" onClick={handleBackClick} disabled={isLoading}>
        {backLabel}
      </Button>

      <div className="flex items-center gap-3">
        {currentStep === 'review' ? (
          <Button
            variant="primary"
            onClick={onCreate}
            isLoading={isLoading}
            disabled={hasCreationFailed}
            leftIcon={<AppIcon name="add" size="inline" />}
          >
            Create Pilot
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={onNext}
            disabled={!canProceed}
            rightIcon={<AppIcon name="chevron-right" size="inline" />}
          >
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}
