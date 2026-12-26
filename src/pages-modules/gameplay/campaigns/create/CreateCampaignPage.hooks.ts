import { useCallback, useState } from 'react';

import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { customEnrollmentRefusal } from '@/lib/campaign/wizard/customEnrollmentRefusal';
import { wizardPilotName } from '@/lib/campaign/wizard/wizardEnrollment';
import { pinSourceVersion } from '@/lib/game-plugin/mapRosterInstanceProvenance';
import {
  campaignStartProblem,
  DEFAULT_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import type {
  BasicInfoStepProps,
  CampaignTypeStepProps,
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from './CreateCampaignPage.types';

import {
  assignPilotToUnit,
  createEntityId,
  removePilotAssignments,
  removeUnitAssignment,
} from './CreateCampaignPage.utils';

interface UseCampaignWizardNavigationOptions {
  stepCount: number;
  campaignName: string;
  startDate: string;
  campaignType: CampaignType;
  /** Why the chosen units cannot go on, or null. */
  rosterProblem: string | null;
}

/** The wizard step where units are chosen. */
const ROSTER_STEP = 3;

interface UseCampaignWizardNavigationResult {
  currentStep: number;
  localError: string | null;
  setLocalError: (value: string | null) => void;
  handleNext: () => void;
  handleBack: () => void;
}

interface UseCampaignRosterDraftResult {
  selectedUnits: SelectedUnit[];
  selectedPilots: SelectedPilot[];
  pilotAssignments: PilotAssignments;
  /** Why the last custom design could not join the roster, if it could not. */
  enrollmentRefusal: string | null;
  handleAddTemplateUnit: (
    templateName: string,
    tonnage: number,
    unitRef: string,
    unitSource?: RosterUnitSource,
    sourceVersion?: number,
    year?: number,
  ) => void;
  handleRemoveUnit: (unitId: string) => void;
  handleAddPilot: () => void;
  handleRemovePilot: (pilotId: string) => void;
  handleAssignPilot: (unitId: string, pilotId: string) => void;
  handleSelectTrade: (pilotId: string, trade: CampaignPersonnelRole) => void;
}

export function useCampaignWizardNavigation({
  stepCount,
  campaignName,
  startDate,
  campaignType,
  rosterProblem,
}: UseCampaignWizardNavigationOptions): UseCampaignWizardNavigationResult {
  const [currentStep, setCurrentStep] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleNext = useCallback(() => {
    setLocalError(null);

    if (currentStep === 0 && !campaignName.trim()) {
      setLocalError('Campaign name is required');
      return;
    }
    // The date field shows its own error; the type is chosen on the next step.
    if (
      currentStep === 0 &&
      campaignStartProblem(startDate, CampaignType.MERCENARY)
    )
      return;
    const problem =
      (currentStep > 0
        ? campaignStartProblem(startDate, campaignType)
        : null) ?? (currentStep === ROSTER_STEP ? rosterProblem : null);
    if (problem) {
      setLocalError(problem);
      return;
    }

    setCurrentStep((previous) => Math.min(previous + 1, stepCount - 1));
  }, [
    campaignName,
    campaignType,
    currentStep,
    rosterProblem,
    startDate,
    stepCount,
  ]);

  const handleBack = useCallback(() => {
    setCurrentStep((previous) => Math.max(previous - 1, 0));
  }, []);

  return {
    currentStep,
    localError,
    setLocalError,
    handleNext,
    handleBack,
  };
}

export function useCampaignRosterDraft(): UseCampaignRosterDraftResult {
  const [selectedUnits, setSelectedUnits] = useState<SelectedUnit[]>([]);
  const [selectedPilots, setSelectedPilots] = useState<SelectedPilot[]>([]);
  const [pilotAssignments, setPilotAssignments] = useState<PilotAssignments>(
    {},
  );
  const [enrollmentRefusal, setEnrollmentRefusal] = useState<string | null>(
    null,
  );

  const handleAddTemplateUnit = useCallback(
    (
      templateName: string,
      tonnage: number,
      unitRef: string,
      unitSource?: RosterUnitSource,
      sourceVersion?: number,
      year?: number,
    ) => {
      const refusal = customEnrollmentRefusal({
        name: templateName,
        unitSource,
        sourceVersion,
      });
      setEnrollmentRefusal(refusal);
      if (refusal) return;
      const unitId = createEntityId('unit');
      setSelectedUnits((previous) => {
        return [
          ...previous,
          {
            id: unitId,
            name: templateName,
            tonnage,
            year,
            unitRef,
            ...(unitSource ? { unitSource } : {}),
            sourceVersion: pinSourceVersion(sourceVersion),
          },
        ];
      });
    },
    [],
  );

  const handleRemoveUnit = useCallback((unitId: string) => {
    setSelectedUnits((previous) =>
      previous.filter((unit) => unit.id !== unitId),
    );
    setPilotAssignments((previous) => removeUnitAssignment(previous, unitId));
  }, []);

  const handleAddPilot = useCallback(() => {
    const pilotId = createEntityId('pilot');
    setSelectedPilots((previous) => [
      ...previous,
      { id: pilotId, name: wizardPilotName(previous.length) },
    ]);
  }, []);

  const handleRemovePilot = useCallback((pilotId: string) => {
    setSelectedPilots((previous) =>
      previous.filter((pilot) => pilot.id !== pilotId),
    );
    setPilotAssignments((previous) =>
      removePilotAssignments(previous, pilotId),
    );
  }, []);

  const handleAssignPilot = useCallback((unitId: string, pilotId: string) => {
    setPilotAssignments((previous) =>
      assignPilotToUnit(previous, unitId, pilotId),
    );
  }, []);

  const handleSelectTrade = useCallback(
    (pilotId: string, trade: CampaignPersonnelRole) => {
      setSelectedPilots((previous) =>
        previous.map((pilot) =>
          pilot.id === pilotId ? { ...pilot, trade } : pilot,
        ),
      );
    },
    [],
  );

  return {
    selectedUnits,
    selectedPilots,
    pilotAssignments,
    enrollmentRefusal,
    handleAddTemplateUnit,
    handleRemoveUnit,
    handleAddPilot,
    handleRemovePilot,
    handleAssignPilot,
    handleSelectTrade,
  };
}

type CampaignKind = Pick<
  BasicInfoStepProps,
  'startDate' | 'onStartDateChange'
> &
  CampaignTypeStepProps;

/** The type of force, the day it starts and the House or Clan it serves. */
export function useCampaignKind(): CampaignKind {
  const [startDate, setStartDate] = useState(DEFAULT_CAMPAIGN_START);
  const [campaignType, setCampaignType] = useState<CampaignType>(
    CampaignType.MERCENARY,
  );
  const [homeFaction, setHomeFaction] = useState('');
  // Another type or date has other factions.
  const onSelectType = useCallback(
    (type: CampaignType) => {
      if (type === campaignType) return;
      setCampaignType(type);
      setHomeFaction('');
    },
    [campaignType],
  );
  const onStartDateChange = useCallback((day: string) => {
    setStartDate(day);
    setHomeFaction('');
  }, []);
  return {
    startDate,
    campaignType,
    homeFaction,
    onHomeFactionChange: setHomeFaction,
    onSelectType,
    onStartDateChange,
  };
}
