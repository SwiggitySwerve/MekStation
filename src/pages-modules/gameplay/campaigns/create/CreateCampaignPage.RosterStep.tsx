import dynamic from 'next/dynamic';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import {
  Badge,
  Button,
  IconButton,
  LoadingState,
  Notice,
  Select,
} from '@/components/ui';
import { SavedDesignPicker } from '@/components/units/SavedDesignPicker';
import { CREW_TRADES } from '@/lib/campaign/personnel/tradeTraining';
import { WIZARD_REPRESENTATIVE_UNITS } from '@/lib/campaign/wizard/representativeUnits';
import { getAssignedUnitIdForPilot } from '@/lib/campaign/wizard/wizardEnrollment';
import { CANONICAL_LIBRARY_SOURCE_VERSION } from '@/lib/game-plugin/mekstationGamePlugin';
import { listCampaignRosterDesigns } from '@/services/units/listCampaignRosterDesigns';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import type { RosterStepProps } from './CreateCampaignPage.types';

import { unitYearProblem } from './CreateCampaignPage.utils';

/** Apart from the page: its pictures need the list of every miniature. */
const CatalogSection = dynamic(
  () =>
    import('./CreateCampaignPage.CatalogSection').then(
      (section) => section.CatalogSection,
    ),
  { loading: () => <LoadingState message="Loading catalog…" /> },
);

/** Test id kept stable for e2e helpers: `add-unit-light-mech`, etc. */
function stockTemplateTestId(weightClass: string): string {
  return `add-unit-${weightClass.toLowerCase().replace(/\s+/g, '-')}-mech`;
}

export function RosterStep({
  selectedUnits,
  selectedPilots,
  pilotAssignments,
  onAddTemplateUnit,
  onRemoveUnit,
  onAddPilot,
  onRemovePilot,
  onAssignPilot,
  startDate,
  onSelectTrade,
  loadSavedDesignIndex = listCampaignRosterDesigns,
  enrollmentRefusal = null,
}: RosterStepProps): React.ReactElement {
  const startYear = Number(startDate.slice(0, 4));
  const yearProblem = unitYearProblem(selectedUnits, startDate);
  return (
    <CampaignPanel
      title="Configure Roster"
      note="Select BattleMechs, vehicles, aircraft, infantry and battle armor and assign pilots for your campaign."
      className="mx-auto max-w-3xl"
    >
      <div className="mb-6 space-y-3">
        <h3 className="text-text-theme-primary text-sm font-medium">
          Units ({selectedUnits.length})
        </h3>

        {enrollmentRefusal ? <Notice>{enrollmentRefusal}</Notice> : null}
        {yearProblem ? <Notice>{yearProblem}</Notice> : null}

        {selectedUnits.length > 0 ? (
          <ul className="space-y-2">
            {selectedUnits.map((unit) => (
              <li
                key={unit.id}
                className="border-border-theme-subtle bg-surface-base/50 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                data-testid={`roster-unit-${unit.id}`}
                data-unit-ref={unit.unitRef ?? ''}
                data-unit-source={unit.unitSource ?? ''}
                data-source-version={unit.sourceVersion ?? ''}
              >
                <div className="flex items-center gap-3">
                  {unit.tonnage > 0 && (
                    <Badge variant="emerald" size="sm">
                      {unit.tonnage}t
                    </Badge>
                  )}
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
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-border-theme text-text-theme-secondary rounded-lg border border-dashed px-3 py-4 text-center text-sm">
            No units yet. Add a stock template, a catalog unit or a saved design
            below.
          </p>
        )}

        <h3 className="text-text-theme-primary pt-2 text-sm font-medium">
          Stock Templates
        </h3>
        {/* Rows, not choice cards: each press adds another copy. */}
        <ul className="grid gap-2 sm:grid-cols-2">
          {WIZARD_REPRESENTATIVE_UNITS.filter(
            ({ year }) => year <= startYear,
          ).map((representativeUnit) => (
            <CampaignRow
              key={representativeUnit.unitRef}
              level={4}
              title={representativeUnit.unitName}
              facts={
                <>
                  <CampaignFact icon="weight" word="Weight">
                    {`${representativeUnit.weightClass}, ${representativeUnit.tonnage}t`}
                  </CampaignFact>
                  <span>
                    Walk {representativeUnit.walkMP} / Jump{' '}
                    {representativeUnit.jumpMP}
                  </span>
                </>
              }
              actions={
                <Button
                  variant="secondary"
                  aria-label={`Add stock template ${representativeUnit.unitName}`}
                  onClick={() =>
                    onAddTemplateUnit(
                      representativeUnit.unitName,
                      representativeUnit.tonnage,
                      representativeUnit.unitRef,
                      'canonical',
                      CANONICAL_LIBRARY_SOURCE_VERSION,
                      representativeUnit.year,
                    )
                  }
                  data-testid={stockTemplateTestId(
                    representativeUnit.weightClass,
                  )}
                >
                  Add
                </Button>
              }
            />
          ))}
        </ul>

        <CatalogSection latestYear={startYear} onAdd={onAddTemplateUnit} />

        <SavedDesignPicker
          loadSavedDesignIndex={loadSavedDesignIndex}
          latestYear={startYear}
          onAdd={(name, tonnage, unitRef, sourceVersion, year) =>
            onAddTemplateUnit(
              name,
              tonnage,
              unitRef,
              'custom',
              sourceVersion,
              year,
            )
          }
        />
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-text-theme-primary text-sm font-medium">
            Pilots ({selectedPilots.length})
          </h3>
          <Button
            variant="secondary"
            onClick={onAddPilot}
            data-testid="add-pilot-btn"
          >
            Add Pilot
          </Button>
        </div>

        {selectedPilots.length > 0 ? (
          <ul className="space-y-2">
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
                    <>
                      {!assignedUnitId && (
                        <div className="w-52">
                          <Select
                            variant="compact"
                            aria-label={`Trade of ${pilot.name}`}
                            value={pilot.trade ?? CampaignPersonnelRole.PILOT}
                            onChange={(event) => {
                              const trade = CREW_TRADES.find(
                                (one) => one === event.target.value,
                              );
                              if (trade) onSelectTrade(pilot.id, trade);
                            }}
                            options={CREW_TRADES.map((trade) => ({
                              value: trade,
                              label: trade,
                            }))}
                          />
                        </div>
                      )}
                      <IconButton
                        icon="trash"
                        label={`Remove ${pilot.name} from roster`}
                        onClick={() => onRemovePilot(pilot.id)}
                      />
                    </>
                  }
                />
              );
            })}
          </ul>
        ) : (
          <p className="border-border-theme text-text-theme-secondary rounded-lg border border-dashed px-3 py-4 text-center text-sm">
            No pilots yet. Add pilots to crew your units.
          </p>
        )}
      </div>
    </CampaignPanel>
  );
}
