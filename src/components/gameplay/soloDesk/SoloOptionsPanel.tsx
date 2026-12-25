/**
 * The campaign options a Solo owner can change between missions, with the
 * labels, descriptions and choices of the options page. A change is sent at
 * once; the panel shows the saved values of the desk.
 */
import type { ReactElement } from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { ISoloOptions } from '@/types/campaign/SoloOptions';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Select, Switch } from '@/components/ui';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { campaignOptionSections } from '@/types/campaign/options/workingOptions';
import { entryAt } from '@/utils/indexed';

interface ISoloOptionsPanelProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onSave: (
    command: ISoloOptions & {
      readonly kind: 'SetOptions';
      readonly expected: ISoloOperationDesk['head'];
    },
  ) => Promise<boolean>;
}

export function SoloOptionsPanel({
  desk,
  busy,
  onSave,
}: ISoloOptionsPanelProps): ReactElement | null {
  const { options, head } = desk;
  if (!options) return null;
  const fields = Object.fromEntries(
    campaignOptionSections({ ...createDefaultCampaignOptions(), ...options })
      .flatMap((section) => section.fields)
      .map((field) => [field.id, field]),
  );
  const medical = entryAt(fields, 'medicalSystem');
  const fatigue = entryAt(fields, 'useFatigue');
  const save = (change: Partial<ISoloOptions>) =>
    void onSave({
      kind: 'SetOptions',
      expected: head,
      ...options,
      ...change,
    });

  return (
    <CampaignPanel
      title="Campaign Options"
      note="Wounds heal with rest or clinic care. A hired doctor also treats them on the days your orders take, except in older campaigns."
      data-testid="solo-options"
    >
      <div className="space-y-4">
        <Select
          label={medical.meta.label}
          description={medical.meta.description}
          value={options.medicalSystem}
          disabled={busy}
          options={medical.choices?.map(({ value, label }) => ({
            value: String(value),
            label,
          }))}
          onChange={(event) =>
            save({
              medicalSystem:
                event.target.value === MedicalSystem.ADVANCED
                  ? MedicalSystem.ADVANCED
                  : MedicalSystem.STANDARD,
            })
          }
        />
        <Switch
          label={fatigue.meta.label}
          description={fatigue.meta.description}
          checked={options.useFatigue}
          disabled={busy}
          onChange={(useFatigue) => save({ useFatigue })}
        />
      </div>
    </CampaignPanel>
  );
}
