import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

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
  /** `YYYY-MM-DD`; only factions that exist then are offered. */
  startDate: string;
  /** The House or Clan, for the types that have one. */
  factionId?: string;
  onSelectFaction: (faction: string) => void;
  onSelectType: (type: CampaignType) => void;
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
}

export interface ReviewStepProps {
  startDate: string;
  name: string;
  description: string;
  campaignType: CampaignType;
  factionId?: string;
  selectedPreset: CampaignPreset;
  selectedPresetName?: string;
  selectedPresetDescription?: string;
  unitCount: number;
  pilotCount: number;
}
