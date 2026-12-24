import React, { useId } from 'react';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { type WizardStep } from './WizardTypes';

interface PilotCreationWizardFooterProps {
  blockedReason: string | null;
  currentStep: WizardStep;
  isLoading: boolean;
  hasCreationFailed: boolean;
  onBack: () => void;
  onClose: () => void;
  onCreate: () => void;
  onNext: () => void;
}

export function PilotCreationWizardFooter({
  blockedReason,
  currentStep,
  isLoading,
  hasCreationFailed,
  onBack,
  onClose,
  onCreate,
  onNext,
}: PilotCreationWizardFooterProps): React.ReactElement {
  const reasonId = useId();
  const reason =
    currentStep !== 'review'
      ? blockedReason
      : hasCreationFailed
        ? 'Check the roster before creating another pilot.'
        : null;
  const backLabel = hasCreationFailed
    ? 'Return to Roster'
    : currentStep === 'mode'
      ? 'Cancel'
      : 'Back';
  const handleBackClick =
    hasCreationFailed || currentStep === 'mode' ? onClose : onBack;

  return (
    <div className="border-border-theme-subtle bg-surface-deep/50 flex flex-wrap items-center justify-end gap-2 border-t px-6 py-4">
      <Button
        variant="ghost"
        onClick={handleBackClick}
        disabled={isLoading}
        className="mr-auto"
      >
        {backLabel}
      </Button>

      {reason && (
        <p id={reasonId} className="text-text-theme-secondary text-xs">
          {reason}
        </p>
      )}
      {currentStep === 'review' ? (
        <Button
          variant="primary"
          onClick={onCreate}
          isLoading={isLoading}
          disabled={hasCreationFailed}
          aria-describedby={reason ? reasonId : undefined}
          leftIcon={<AppIcon name="add" size="inline" />}
        >
          Create Pilot
        </Button>
      ) : (
        <Button
          variant="primary"
          onClick={onNext}
          disabled={!!reason}
          aria-describedby={reason ? reasonId : undefined}
          rightIcon={<AppIcon name="chevron-right" size="inline" />}
        >
          Continue
        </Button>
      )}
    </div>
  );
}
