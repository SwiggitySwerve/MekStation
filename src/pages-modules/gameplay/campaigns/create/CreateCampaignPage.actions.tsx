/** Cancel or Back, and Continue or Create, under each step of the wizard. */
import { Button } from '@/components/ui';

interface CampaignWizardActionsProps {
  currentStep: number;
  stepCount: number;
  isSubmitting: boolean;
  onBack: () => void;
  onCancel: () => void;
  onNext: () => void;
  onSubmit: () => void;
}

export function CampaignWizardActions({
  currentStep,
  stepCount,
  isSubmitting,
  onBack,
  onCancel,
  onNext,
  onSubmit,
}: CampaignWizardActionsProps): React.ReactElement {
  const isFirstStep = currentStep === 0;
  const isReviewStep = currentStep === stepCount - 1;

  return (
    <div className="flex max-w-3xl justify-between">
      <Button
        type="button"
        variant="ghost"
        className="quiet-start"
        onClick={isFirstStep ? onCancel : onBack}
        data-testid={isFirstStep ? 'wizard-cancel-btn' : 'wizard-back-btn'}
      >
        {isFirstStep ? 'Cancel' : 'Back'}
      </Button>

      {isReviewStep ? (
        <Button
          type="button"
          variant="primary"
          onClick={onSubmit}
          disabled={isSubmitting}
          data-testid="wizard-submit-btn"
        >
          {isSubmitting ? 'Creating...' : 'Create Campaign'}
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          onClick={onNext}
          data-testid="wizard-next-btn"
        >
          Continue
        </Button>
      )}
    </div>
  );
}
