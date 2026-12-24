import type { AppIconName } from '@/components/ui/AppIcon';

import { CampaignChoiceCard } from '@/components/campaign/CampaignChoiceCard';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import { Input, Textarea } from '@/components/ui';
import { ALL_PRESETS, CampaignPreset } from '@/types/campaign/CampaignPreset';
import {
  CAMPAIGN_TYPE_DESCRIPTIONS,
  CAMPAIGN_TYPE_DISPLAY,
  CampaignType,
} from '@/types/campaign/CampaignType';

import type {
  BasicInfoStepProps,
  CampaignTypeStepProps,
  PresetStepProps,
  ReviewStepProps,
} from './CreateCampaignPage.types';

const TYPE_ICONS: Record<CampaignType, AppIconName> = {
  [CampaignType.MERCENARY]: 'money',
  [CampaignType.HOUSE_COMMAND]: 'shield',
  [CampaignType.CLAN]: 'star',
  [CampaignType.PIRATE]: 'destroyed',
  [CampaignType.COMSTAR]: 'network',
};

const PRESET_ICONS: Record<CampaignPreset, AppIconName> = {
  [CampaignPreset.CASUAL]: 'quick',
  [CampaignPreset.STANDARD]: 'swords',
  [CampaignPreset.FULL]: 'layers',
  [CampaignPreset.CUSTOM]: 'settings',
};

const PRESET_FEATURES: Record<CampaignPreset, readonly string[]> = {
  [CampaignPreset.CASUAL]: [
    'No Turnover',
    'No Taxes',
    'Fast Healing',
    'No Maintenance',
  ],
  [CampaignPreset.STANDARD]: [
    'Turnover',
    'Salaries',
    'Faction Standing',
    'Random Events',
  ],
  [CampaignPreset.FULL]: [
    'All Systems',
    'Taxes',
    'Acquisition',
    'Food & Housing',
  ],
  [CampaignPreset.CUSTOM]: ['Manual Config', 'Default Values'],
};

export function BasicInfoStep({
  name,
  description,
  onNameChange,
  onDescriptionChange,
}: BasicInfoStepProps): React.ReactElement {
  return (
    <CampaignPanel title="Campaign Details" className="mx-auto max-w-2xl">
      <div className="space-y-6">
        <Input
          id="name"
          label="Campaign Name *"
          type="text"
          placeholder="e.g., Operation Steel Thunder"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          required
          data-testid="campaign-name-input"
        />
        <Textarea
          id="description"
          label="Description"
          placeholder="What is this campaign about? Set the stage for your mercenary company..."
          value={description}
          onChange={(event) => onDescriptionChange(event.target.value)}
          rows={4}
          data-testid="campaign-description-input"
        />
      </div>
    </CampaignPanel>
  );
}

export function CampaignTypeStep({
  campaignType,
  onSelectType,
}: CampaignTypeStepProps): React.ReactElement {
  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="text-text-theme-primary mb-2 text-center text-xl font-semibold">
        Campaign Type
      </h2>
      <p className="text-text-theme-secondary mb-6 text-center">
        Choose the type of campaign you want to run
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Object.values(CampaignType).map((type) => (
          <CampaignChoiceCard
            key={type}
            icon={TYPE_ICONS[type]}
            title={CAMPAIGN_TYPE_DISPLAY[type]}
            description={CAMPAIGN_TYPE_DESCRIPTIONS[type]}
            selected={campaignType === type}
            onSelect={() => onSelectType(type)}
          />
        ))}
      </div>
    </div>
  );
}

export function PresetStep({
  selectedPreset,
  onSelectPreset,
}: PresetStepProps): React.ReactElement {
  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="text-text-theme-primary mb-2 text-center text-xl font-semibold">
        Campaign Preset
      </h2>
      <p className="text-text-theme-secondary mb-6 text-center">
        Choose a configuration preset - you can customize individual options
        later
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {ALL_PRESETS.map((preset) => (
          <CampaignChoiceCard
            key={preset.id}
            icon={PRESET_ICONS[preset.id]}
            title={preset.name}
            description={preset.description}
            features={PRESET_FEATURES[preset.id]}
            selected={selectedPreset === preset.id}
            onSelect={() => onSelectPreset(preset.id)}
            data-testid={`template-${preset.id}`}
          />
        ))}
      </div>
    </div>
  );
}

export { RosterStep } from './CreateCampaignPage.RosterStep';

export function ReviewStep({
  name,
  description,
  campaignType,
  selectedPresetName,
  selectedPresetDescription,
  unitCount,
  pilotCount,
}: ReviewStepProps): React.ReactElement {
  return (
    <CampaignPanel title="Review Campaign" className="mx-auto max-w-2xl">
      <div className="space-y-4">
        <div className="bg-surface-deep rounded-lg p-4">
          <div className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
            Name
          </div>
          <div className="text-text-theme-primary text-lg font-semibold">
            {name}
          </div>
        </div>

        {description && (
          <div className="bg-surface-deep rounded-lg p-4">
            <div className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
              Description
            </div>
            <div className="text-text-theme-secondary">{description}</div>
          </div>
        )}

        <div className="bg-surface-deep rounded-lg p-4">
          <div className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
            Campaign Type
          </div>
          <div className="text-text-theme-primary font-medium">
            {CAMPAIGN_TYPE_DISPLAY[campaignType]}
          </div>
        </div>

        <div className="bg-surface-deep rounded-lg p-4">
          <div className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
            Preset
          </div>
          <div className="text-text-theme-primary font-medium">
            {selectedPresetName ?? 'Custom'}
          </div>
          {selectedPresetDescription && (
            <div className="text-text-theme-secondary mt-1 text-sm">
              {selectedPresetDescription}
            </div>
          )}
        </div>

        <div className="bg-surface-deep rounded-lg p-4">
          <div className="text-text-theme-muted mb-2 text-xs tracking-wide uppercase">
            Roster
          </div>
          <div className="text-text-theme-primary flex gap-4 font-medium">
            <CampaignFact icon="mech" word="Units">
              {unitCount || 'None selected'}
            </CampaignFact>
            <CampaignFact icon="pilot" word="Pilots">
              {pilotCount || 'None selected'}
            </CampaignFact>
          </div>
        </div>
      </div>
    </CampaignPanel>
  );
}
