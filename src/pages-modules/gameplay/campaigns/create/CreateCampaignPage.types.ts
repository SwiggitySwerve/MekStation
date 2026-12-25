import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

export interface SelectedUnit {
  id: string;
  unitRef?: string;
  unitSource?: RosterUnitSource;
  sourceVersion?: number;
  name: string;
  tonnage: number;
  /** The year the design is first built; a saved design may name none. */
  year?: number;
}

export interface SelectedPilot {
  id: string;
  name: string;
  /** The trade of a reserve; absent means 'Mech pilot. */
  trade?: CampaignPersonnelRole;
}

export type PilotAssignments = Record<string, string>;

export interface BasicInfoStepProps {
  name: string;
  description: string;
  /** `YYYY-MM-DD`. */
  startDate: string;
  onStartDateChange: (day: string) => void;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
}

export interface CampaignTypeStepProps {
  campaignType: CampaignType;
  onSelectType: (type: CampaignType) => void;
  /** `YYYY-MM-DD`. */
  startDate: string;
  /** The House or Clan the force serves; empty when none is chosen. */
  homeFaction: string;
  onHomeFactionChange: (faction: string) => void;
}

export interface PresetStepProps {
  selectedPreset: CampaignPreset;
  onSelectPreset: (preset: CampaignPreset) => void;
}

export interface RosterStepProps {
  selectedUnits: SelectedUnit[];
  selectedPilots: SelectedPilot[];
  pilotAssignments: PilotAssignments;
  onAddTemplateUnit: (
    templateName: string,
    tonnage: number,
    unitRef: string,
    unitSource?: RosterUnitSource,
    sourceVersion?: number,
    year?: number,
  ) => void;
  /** `YYYY-MM-DD`; units built after its year are not offered. */
  startDate: string;
  loadSavedDesignIndex?: () => Promise<readonly unknown[]>;
  enrollmentRefusal?: string | null;
  onRemoveUnit: (unitId: string) => void;
  onAddPilot: () => void;
  onRemovePilot: (pilotId: string) => void;
  onAssignPilot: (unitId: string, pilotId: string) => void;
  /** Sets the trade a pilot has while no unit gives them one. */
  onSelectTrade: (pilotId: string, trade: CampaignPersonnelRole) => void;
}

export interface ReviewStepProps {
  startDate: string;
  name: string;
  description: string;
  campaignType: CampaignType;
  homeFaction: string;
  selectedPreset: CampaignPreset;
  selectedPresetName?: string;
  selectedPresetDescription?: string;
  unitCount: number;
  pilotCount: number;
}
