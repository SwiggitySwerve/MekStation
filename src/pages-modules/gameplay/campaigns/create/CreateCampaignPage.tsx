import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { useToast } from '@/components/shared/Toast';
import { Button, Notice, PageLayout, StepIndicator } from '@/components/ui';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { CampaignPreset, ALL_PRESETS } from '@/types/campaign/CampaignPreset';
import { DEFAULT_CAMPAIGN_START } from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';

import type {
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from './CreateCampaignPage.types';

import {
  useCampaignRosterDraft,
  useCampaignWizardNavigation,
} from './CreateCampaignPage.hooks';
import {
  BasicInfoStep,
  CampaignTypeStep,
  PresetStep,
  ReviewStep,
  RosterStep,
} from './CreateCampaignPage.sections';
import {
  useSoloCampaignDraft,
  useSoloCampaignSubmit,
} from './CreateCampaignPage.solo';
import { deriveSoloEnrollment } from './CreateCampaignPage.soloEnrollment';
import {
  SoloBattleRulesPanel,
  SoloBattlesChoice,
  SoloReviewPanel,
} from './CreateCampaignPage.soloSections';
import {
  forgetFailedCreation,
  submitCampaignCreation,
} from './CreateCampaignPage.submit';
import { unitYearProblem } from './CreateCampaignPage.utils';

const WIZARD_STEPS = ['Basic Info', 'Type', 'Preset', 'Roster', 'Review'];

interface StepContentInput {
  campaignType: CampaignType;
  currentStep: number;
  description: string;
  name: string;
  pilotAssignments: PilotAssignments;
  selectedPilots: SelectedPilot[];
  selectedPreset: CampaignPreset;
  selectedPresetDef?: (typeof ALL_PRESETS)[number];
  selectedUnits: SelectedUnit[];
  enrollmentRefusal: string | null;
  onAddPilot: () => void;
  onAddTemplateUnit: (
    templateName: string,
    tonnage: number,
    unitRef: string,
    unitSource?: RosterUnitSource,
    sourceVersion?: number,
    year?: number,
  ) => void;
  onAssignPilot: (unitId: string, pilotId: string) => void;
  onDescriptionChange: (description: string) => void;
  onNameChange: (name: string) => void;
  onRemovePilot: (pilotId: string) => void;
  onRemoveUnit: (unitId: string) => void;
  onSelectPreset: (preset: CampaignPreset) => void;
  onSelectType: (type: CampaignType) => void;
  startDate: string;
  onStartDateChange: (day: string) => void;
}

interface CampaignWizardActionsProps {
  currentStep: number;
  isSubmitting: boolean;
  onBack: () => void;
  onCancel: () => void;
  onNext: () => void;
  onSubmit: () => void;
}

function renderStepContent({
  campaignType,
  currentStep,
  description,
  name,
  pilotAssignments,
  selectedPilots,
  selectedPreset,
  selectedPresetDef,
  selectedUnits,
  enrollmentRefusal,
  onAddPilot,
  onAddTemplateUnit,
  onAssignPilot,
  onDescriptionChange,
  onNameChange,
  onRemovePilot,
  onRemoveUnit,
  onSelectPreset,
  onSelectType,
  startDate,
  onStartDateChange,
}: StepContentInput): React.ReactNode {
  switch (currentStep) {
    case 0:
      return (
        <BasicInfoStep
          name={name}
          description={description}
          startDate={startDate}
          onStartDateChange={onStartDateChange}
          onNameChange={onNameChange}
          onDescriptionChange={onDescriptionChange}
        />
      );
    case 1:
      return (
        <CampaignTypeStep
          campaignType={campaignType}
          onSelectType={onSelectType}
        />
      );
    case 2:
      return (
        <PresetStep
          selectedPreset={selectedPreset}
          onSelectPreset={onSelectPreset}
        />
      );
    case 3:
      return (
        <RosterStep
          startDate={startDate}
          selectedUnits={selectedUnits}
          selectedPilots={selectedPilots}
          pilotAssignments={pilotAssignments}
          onAddTemplateUnit={onAddTemplateUnit}
          enrollmentRefusal={enrollmentRefusal}
          onRemoveUnit={onRemoveUnit}
          onAddPilot={onAddPilot}
          onRemovePilot={onRemovePilot}
          onAssignPilot={onAssignPilot}
        />
      );
    case 4:
      return (
        <ReviewStep
          startDate={startDate}
          name={name}
          description={description}
          campaignType={campaignType}
          selectedPreset={selectedPreset}
          selectedPresetName={selectedPresetDef?.name}
          selectedPresetDescription={selectedPresetDef?.description}
          unitCount={selectedUnits.length}
          pilotCount={selectedPilots.length}
        />
      );
    default:
      return null;
  }
}

function CampaignWizardActions({
  currentStep,
  isSubmitting,
  onBack,
  onCancel,
  onNext,
  onSubmit,
}: CampaignWizardActionsProps): React.ReactElement {
  const isFirstStep = currentStep === 0;
  const isReviewStep = currentStep === WIZARD_STEPS.length - 1;

  return (
    <div className="mx-auto flex max-w-3xl justify-between">
      <Button
        type="button"
        variant="ghost"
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

export default function CreateCampaignPage(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const { showToast } = useToast();
  useEffect(() => forgetFailedCreation, []);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(DEFAULT_CAMPAIGN_START);
  const [campaignType, setCampaignType] = useState<CampaignType>(
    CampaignType.MERCENARY,
  );
  const [selectedPreset, setSelectedPreset] = useState<CampaignPreset>(
    CampaignPreset.STANDARD,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    selectedUnits,
    selectedPilots,
    pilotAssignments,
    enrollmentRefusal,
    handleAddTemplateUnit,
    handleRemoveUnit,
    handleAddPilot,
    handleRemovePilot,
    handleAssignPilot,
  } = useCampaignRosterDraft();

  const { currentStep, localError, setLocalError, handleNext, handleBack } =
    useCampaignWizardNavigation({
      stepCount: WIZARD_STEPS.length,
      campaignName: name,
      startDate,
      campaignType,
      rosterProblem: unitYearProblem(selectedUnits, startDate),
    });

  const selectedPresetDef = useMemo(() => {
    return ALL_PRESETS.find((preset) => preset.id === selectedPreset);
  }, [selectedPreset]);

  const solo = useSoloCampaignDraft();
  const soloSubmit = useSoloCampaignSubmit({ router, showToast });
  const soloDerivation = useMemo(
    () =>
      solo.enabled
        ? deriveSoloEnrollment({
            name,
            description,
            startDate,
            campaignType,
            selectedPreset,
            selectedUnits,
            selectedPilots,
            pilotAssignments,
            battleRules: solo.battleRules,
          })
        : null,
    [
      solo.enabled,
      solo.battleRules,
      name,
      description,
      startDate,
      campaignType,
      selectedPreset,
      selectedUnits,
      selectedPilots,
      pilotAssignments,
    ],
  );

  const handleOrdinarySubmit = useCallback(
    () =>
      submitCampaignCreation({
        campaignType,
        description,
        name,
        pilotAssignments,
        router,
        selectedPilots,
        selectedPreset,
        selectedUnits,
        setIsSubmitting,
        setLocalError,
        showToast,
        startDate,
        store,
      }),
    [
      campaignType,
      description,
      name,
      pilotAssignments,
      router,
      selectedPilots,
      selectedPreset,
      selectedUnits,
      setLocalError,
      showToast,
      startDate,
      store,
    ],
  );
  const { submit: submitSolo } = soloSubmit;
  const handleSubmit = useCallback(
    () =>
      soloDerivation ? submitSolo(soloDerivation) : handleOrdinarySubmit(),
    [handleOrdinarySubmit, soloDerivation, submitSolo],
  );

  const soloPanels: Partial<Record<number, React.ReactNode>> = {};
  soloPanels[0] = (
    <SoloBattlesChoice enabled={solo.enabled} onChange={solo.setEnabled} />
  );
  if (soloDerivation) {
    soloPanels[2] = (
      <SoloBattleRulesPanel
        value={solo.battleRules}
        onChange={solo.setBattleRules}
      />
    );
    soloPanels[WIZARD_STEPS.length - 1] = (
      <SoloReviewPanel
        battleRules={solo.battleRules}
        derivation={soloDerivation}
        submitError={soloSubmit.submitError}
      />
    );
  }

  const handleCancel = useCallback(() => {
    router.push('/gameplay/campaigns');
  }, [router]);

  const stepContent = renderStepContent({
    campaignType,
    currentStep,
    description,
    name,
    pilotAssignments,
    selectedPilots,
    selectedPreset,
    selectedPresetDef,
    selectedUnits,
    enrollmentRefusal,
    onAddPilot: handleAddPilot,
    onAddTemplateUnit: handleAddTemplateUnit,
    onAssignPilot: handleAssignPilot,
    onDescriptionChange: setDescription,
    onNameChange: setName,
    onRemovePilot: handleRemovePilot,
    onRemoveUnit: handleRemoveUnit,
    onSelectPreset: setSelectedPreset,
    onSelectType: setCampaignType,
    startDate,
    onStartDateChange: setStartDate,
  });

  return (
    <PageLayout
      title="New Campaign"
      subtitle="Set up a multi-mission operation"
      maxWidth="wide"
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
    >
      <div className="mb-6">
        <StepIndicator
          steps={WIZARD_STEPS}
          current={currentStep}
          data-testid="campaign-step-indicator"
        />
      </div>

      <div className="mb-8">
        {stepContent}
        {soloPanels[currentStep]}
      </div>

      <Notice className="mx-auto mb-6 max-w-3xl" data-testid="name-error">
        {localError}
      </Notice>

      <CampaignWizardActions
        currentStep={currentStep}
        isSubmitting={soloDerivation ? soloSubmit.isSubmitting : isSubmitting}
        onBack={handleBack}
        onCancel={handleCancel}
        onNext={handleNext}
        onSubmit={handleSubmit}
      />
    </PageLayout>
  );
}
