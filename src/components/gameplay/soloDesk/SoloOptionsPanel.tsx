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
  const { alternateMedical, options, head } = desk;
  if (!options) return null;
  const fields = Object.fromEntries(
    campaignOptionSections({ ...createDefaultCampaignOptions(), ...options })
      .flatMap((section) => section.fields)
      .map((field) => [field.id, field]),
  );
  const medical = entryAt(fields, 'medicalSystem');
  const fatigue = entryAt(fields, 'useFatigue');
  const systems = Object.values(MedicalSystem).filter(
    (value) =>
      value !== MedicalSystem.ALTERNATE ||
      alternateMedical ||
      options.medicalSystem === value,
  );
  const labelOf = (system: MedicalSystem): string =>
    medical.choices?.find(({ value }) => value === system)?.label ?? system;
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
      note={
        options.medicalSystem === MedicalSystem.ALTERNATE
          ? 'Wounds heal by checks on the days your orders take, every day with a hired doctor and on Mondays without one.'
          : 'Wounds heal with rest or clinic care. A hired doctor also treats them on the days your orders take, except in older campaigns.'
      }
      data-testid="solo-options"
    >
      <div className="space-y-4">
        <Select
          label={medical.meta.label}
          description={medical.meta.description}
          value={options.medicalSystem}
          disabled={busy}
          options={systems.map((value) => ({ value, label: labelOf(value) }))}
          onChange={(event) =>
            save({
              medicalSystem:
                systems.find((value) => value === event.target.value) ??
                options.medicalSystem,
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
        <Switch
          label="Enemy Vehicles"
          description="Enemies bring tanks and VTOLs as well as 'Mechs, and stay about as strong. A strong company meets fewer of them."
          checked={options.enemyVehicles === true}
          disabled={busy}
          onChange={(enemyVehicles) => save({ enemyVehicles })}
        />
        <Switch
          label="Enemy Aircraft"
          description="Enemies bring fighters to about one contract battle in ten. The fighters count toward the enemy's strength, and the contract's terms warn you."
          checked={options.enemyAircraft === true}
          disabled={busy}
          onChange={(enemyAircraft) => save({ enemyAircraft })}
        />
      </div>
    </CampaignPanel>
  );
}
