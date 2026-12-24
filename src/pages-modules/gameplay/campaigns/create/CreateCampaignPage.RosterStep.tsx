import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, IconButton, Notice, Select } from '@/components/ui';
import { SavedDesignPicker } from '@/components/units/SavedDesignPicker';
import { WIZARD_REPRESENTATIVE_UNITS } from '@/lib/campaign/wizard/representativeUnits';
import { CANONICAL_LIBRARY_SOURCE_VERSION } from '@/lib/game-plugin/mekstationGamePlugin';
import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';

import type { RosterStepProps } from './CreateCampaignPage.types';

import { getAssignedUnitIdForPilot } from './CreateCampaignPage.utils';

/** Test id kept stable for e2e helpers: `add-unit-light-mech`, etc. */
function stockTemplateTestId(weightClass: string): string {
  return `add-unit-${weightClass.toLowerCase().replace(/\s+/g, '-')}-mech`;
}

const listSavedDesignIndex = (): Promise<readonly unknown[]> =>
  listCampaignSavedDesigns();

export function RosterStep({
  selectedUnits,
  selectedPilots,
  pilotAssignments,
  onAddTemplateUnit,
  onRemoveUnit,
  onAddPilot,
  onRemovePilot,
  onAssignPilot,
  loadSavedDesignIndex = listSavedDesignIndex,
  enrollmentRefusal = null,
}: RosterStepProps): React.ReactElement {
  return (
    <CampaignPanel
      title="Configure Roster"
      note="Select BattleMechs and assign pilots for your campaign"
      className="mx-auto max-w-2xl"
    >
      <div className="mb-6">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-sm font-medium">
            Units ({selectedUnits.length})
          </h3>
        </div>

        <h3 className="text-text-theme-primary mb-2 text-sm font-medium">
          Stock Templates
        </h3>
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {WIZARD_REPRESENTATIVE_UNITS.map((representativeUnit) => (
            <button
              key={representativeUnit.unitRef}
              type="button"
              aria-label={`Add stock template ${representativeUnit.unitName}`}
              onClick={() =>
                onAddTemplateUnit(
                  representativeUnit.unitName,
                  representativeUnit.tonnage,
                  representativeUnit.unitRef,
                  'canonical',
                  CANONICAL_LIBRARY_SOURCE_VERSION,
                )
              }
              className="border-border-theme-subtle bg-surface-deep hover:border-accent/50 hover:bg-surface-raised/50 flex items-center gap-3 rounded-lg border p-3 text-left transition-all"
              data-testid={stockTemplateTestId(representativeUnit.weightClass)}
            >
              <div className="bg-accent/10 text-accent flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold">
                {representativeUnit.tonnage}t
              </div>
              <div>
                <div className="text-text-theme-primary text-sm font-medium">
                  {representativeUnit.weightClass} -{' '}
                  {representativeUnit.unitName}
                </div>
                <div className="text-text-theme-muted text-xs">
                  Walk {representativeUnit.walkMP} / Jump{' '}
                  {representativeUnit.jumpMP}
                </div>
              </div>
            </button>
          ))}
        </div>

        <SavedDesignPicker
          loadSavedDesignIndex={loadSavedDesignIndex}
          onAdd={(name, tonnage, unitRef, sourceVersion) =>
            onAddTemplateUnit(name, tonnage, unitRef, 'custom', sourceVersion)
          }
        />

        {enrollmentRefusal ? (
          <Notice className="mb-4">{enrollmentRefusal}</Notice>
        ) : null}

        {selectedUnits.length > 0 && (
          <div className="space-y-2">
            {selectedUnits.map((unit) => (
              <div
                key={unit.id}
                className="bg-surface-deep border-border-theme-subtle flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                data-testid={`roster-unit-${unit.id}`}
                data-unit-ref={unit.unitRef ?? ''}
                data-unit-source={unit.unitSource ?? ''}
                data-source-version={unit.sourceVersion ?? ''}
              >
                <div className="flex items-center gap-3">
                  <Badge variant="emerald" size="sm">
                    {unit.tonnage}t
                  </Badge>
                  <span className="text-text-theme-primary text-sm font-medium">
                    {unit.name}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-40">
                    <Select
                      variant="compact"
                      aria-label={`Assign pilot to ${unit.name}`}
                      value={pilotAssignments[unit.id] ?? ''}
                      onChange={(event) =>
                        onAssignPilot(unit.id, event.target.value)
                      }
                      placeholder="No pilot"
                      options={selectedPilots.map((pilot) => ({
                        value: pilot.id,
                        label: pilot.name,
                      }))}
                    />
                  </div>
                  <IconButton
                    icon="trash"
                    label={`Remove ${unit.name} from roster`}
                    onClick={() => onRemoveUnit(unit.id)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {selectedUnits.length === 0 && (
          <p className="text-text-theme-muted py-4 text-center text-sm">
            Click a unit type above to add it to your roster
          </p>
        )}
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-sm font-medium">
            Pilots ({selectedPilots.length})
          </h3>
          <Button
            variant="secondary"
            size="sm"
            onClick={onAddPilot}
            data-testid="add-pilot-btn"
          >
            Add Pilot
          </Button>
        </div>

        {selectedPilots.length > 0 ? (
          <div className="space-y-2">
            {selectedPilots.map((pilot) => {
              const assignedUnitId = getAssignedUnitIdForPilot(
                pilotAssignments,
                pilot.id,
              );
              const unitName = assignedUnitId
                ? selectedUnits.find((unit) => unit.id === assignedUnitId)?.name
                : undefined;

              return (
                <CampaignRow
                  key={pilot.id}
                  level={4}
                  title={pilot.name}
                  facts={
                    unitName && (
                      <CampaignFact icon="mech" word="Unit">
                        {unitName}
                      </CampaignFact>
                    )
                  }
                  actions={
                    <IconButton
                      icon="trash"
                      label={`Remove ${pilot.name} from roster`}
                      onClick={() => onRemovePilot(pilot.id)}
                    />
                  }
                />
              );
            })}
          </div>
        ) : (
          <p className="text-text-theme-muted py-4 text-center text-sm">
            Add pilots to crew your BattleMechs
          </p>
        )}
      </div>
    </CampaignPanel>
  );
}
