import { useEffect, useRef, useState } from 'react';

import type { IQuickGameUnitRequest } from '@/types/quickgame';

import { AppearanceSelect } from '@/components/gameplay/miniatureAssets/AppearanceSelect';
import { SmallUnitLine } from '@/components/gameplay/smallUnitLine';
import { Button, Card } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { SavedDesignPicker } from '@/components/units/SavedDesignPicker';
import {
  listQuickGameSavedDesigns,
  loadQuickGameSavedDesign,
} from '@/services/units/quickGameSavedDesigns';
import {
  useQuickGameSelector,
  useQuickGameStore,
} from '@/stores/useQuickGameStore';
import { QuickGameStep } from '@/types/quickgame';
import { isSkirmishFamily } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { infantryKind } from '@/utils/gameplay/infantry/identity';

import { QuickGameModels } from './QuickGameModels';
import {
  DEMO_UNITS,
  loadQuickGameStockDesign,
  SMALL_STARTER_SECTIONS,
} from './quickGameSetup.helpers';

/** Platoons and squads have no tonnage to show and no miniature to choose. */
function isSmallUnit(reference: string): boolean {
  return !!infantryKind({ unitType: parseUnitReference(reference).family });
}

/** The plus sign at the end of a starter button. */
function AddIcon(): React.ReactElement {
  return (
    <SvgIcon
      size="control"
      className="h-5 w-5 text-cyan-400"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 4v16m8-8H4"
      />
    </SvgIcon>
  );
}

export function UnitSelectionStep(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);
  const addUnit = useQuickGameSelector((state) => state.addUnit);
  const removeUnit = useQuickGameSelector((state) => state.removeUnit);
  const updateUnitSkills = useQuickGameSelector(
    (state) => state.updateUnitSkills,
  );
  const nextStep = useQuickGameSelector((state) => state.nextStep);
  const [browse, setBrowse] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<'saved' | 'stock'>();
  const pendingRequest = useRef<symbol | null>(null);

  useEffect(() => {
    setPending(undefined);
    setLoadError(null);
    return () => {
      pendingRequest.current = null;
    };
  }, [game?.id, game?.step]);

  const handleAddDesign = async (
    id: string,
    kind: 'saved' | 'stock',
  ): Promise<void> => {
    const currentGame = useQuickGameStore.getState().game;
    if (
      pendingRequest.current ||
      !game ||
      currentGame?.id !== game.id ||
      currentGame.step !== QuickGameStep.SelectUnits
    )
      return;
    const request = Symbol();
    pendingRequest.current = request;
    const isCurrentRequest = () => {
      const activeGame = useQuickGameStore.getState().game;
      return (
        pendingRequest.current === request &&
        activeGame?.id === game.id &&
        activeGame.step === QuickGameStep.SelectUnits
      );
    };
    setPending(kind);
    setLoadError(null);
    try {
      const unit = await (kind === 'stock'
        ? loadQuickGameStockDesign(id)
        : loadQuickGameSavedDesign(id));
      if (isCurrentRequest()) addUnit(unit);
    } catch (error) {
      if (isCurrentRequest()) {
        setLoadError(
          error instanceof Error ? error.message : 'Unable to load design.',
        );
      }
    } finally {
      if (isCurrentRequest()) {
        pendingRequest.current = null;
        setPending(undefined);
      }
    }
  };

  const handleAddUnit = (unit: IQuickGameUnitRequest) => {
    addUnit(unit);
  };

  const playerUnits = game?.playerForce.units ?? [];

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-6">
        <h2 className="text-text-theme-primary mb-2 text-xl font-semibold">
          Select Your Units
        </h2>
        <p className="text-text-theme-muted text-sm">
          Add units to your force. The opponent will be generated to match your
          total Battle Value.
        </p>
      </div>

      <Card className="mb-6">
        <div className="border-border-theme border-b p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-text-theme-primary font-medium">Your Force</h3>
            <div className="text-text-theme-muted text-sm">
              <span className="font-medium text-cyan-400">
                {game?.playerForce.totalBV.toLocaleString()}
              </span>{' '}
              BV
              {' / '}
              <span>{game?.playerForce.totalTonnage}</span> tons
            </div>
          </div>
        </div>

        <div className="p-4">
          {playerUnits.length === 0 ? (
            <p className="text-text-theme-muted py-8 text-center">
              No units added yet. Add units from the list below.
            </p>
          ) : (
            <div className="space-y-3">
              {playerUnits.map((unit) => (
                <div
                  key={unit.instanceId}
                  className="bg-surface-base flex flex-wrap items-center justify-between gap-2 rounded-lg p-3"
                >
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <p className="text-text-theme-primary font-medium">
                      {unit.name}
                    </p>
                    <div className="text-text-theme-muted mt-1 flex items-center gap-4 text-xs">
                      <span>
                        <SmallUnitLine
                          reference={unit.sourceUnitId}
                          fallback={`${unit.tonnage}t`}
                        />
                      </span>
                      <span>{unit.bv.toLocaleString()} BV</span>
                      <span>
                        Skill: {unit.gunnery}/{unit.piloting}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={'Pilot skill for ' + unit.name}
                      value={`${unit.gunnery}/${unit.piloting}`}
                      onChange={(e) => {
                        const [g, p] = e.target.value.split('/').map(Number);
                        updateUnitSkills(unit.instanceId, g, p);
                      }}
                      className="border-border-theme bg-surface-raised text-text-theme-secondary rounded border px-2 py-1 text-xs"
                    >
                      <option value="3/4">Elite (3/4)</option>
                      <option value="4/5">Regular (4/5)</option>
                      <option value="5/6">Green (5/6)</option>
                    </select>
                    <button
                      onClick={() => removeUnit(unit.instanceId)}
                      className="p-1 text-red-400 hover:text-red-300"
                      aria-label="Remove unit"
                    >
                      <SvgIcon
                        size="inline"
                        className="h-4 w-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </SvgIcon>
                    </button>
                  </div>
                  {!isSmallUnit(unit.sourceUnitId) && (
                    <AppearanceSelect
                      designId={unit.sourceUnitId}
                      tonnage={unit.tonnage}
                      preview
                      label={'Battle miniature for ' + unit.name}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card className="mb-6">
        <div className="border-border-theme border-b p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-text-theme-primary font-medium">
              {browse ? 'Units with 3D models' : 'Available Units'}
            </h3>
            <button
              type="button"
              className="border-border-theme text-accent min-h-11 rounded-lg border px-3 text-sm"
              onClick={() => setBrowse(!browse)}
            >
              {browse ? 'Show starter units' : 'Browse 3D models'}
            </button>
          </div>
          <p className="text-text-theme-muted mt-1 text-xs">
            {browse
              ? 'Select a design, then choose its appearance in Your Force. The model never changes its equipment.'
              : 'Select a starter unit or browse the catalog.'}
          </p>
        </div>

        {browse ? (
          <QuickGameModels
            onAdd={(id) => void handleAddDesign(id, 'stock')}
            pending={!!pending}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
            {DEMO_UNITS.map((unit) => (
              <button
                key={unit.sourceUnitId}
                onClick={() => handleAddUnit(unit)}
                className="hover:bg-surface-raised border-border-theme bg-surface-base flex items-center justify-between rounded-lg border p-3 text-left transition-colors hover:border-cyan-500/50"
              >
                <div>
                  <p className="text-text-theme-primary text-sm font-medium">
                    {unit.name}
                  </p>
                  <div className="text-text-theme-muted mt-1 flex items-center gap-3 text-xs">
                    <span>{unit.tonnage}t</span>
                    <span>{unit.bv.toLocaleString()} BV</span>
                  </div>
                </div>
                <AddIcon />
              </button>
            ))}
            {SMALL_STARTER_SECTIONS.map(({ title, units }) => {
              const open = units.filter((unit) =>
                isSkirmishFamily(unit.family),
              );
              return (
                open.length > 0 && (
                  <section key={title} className="col-span-full">
                    <h4 className="text-text-theme-primary mb-2 text-sm font-medium">
                      {title}
                    </h4>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {open.map((unit) => (
                        <button
                          key={unit.reference}
                          onClick={() =>
                            void handleAddDesign(unit.reference, 'stock')
                          }
                          className="hover:bg-surface-raised border-border-theme bg-surface-base flex items-center justify-between rounded-lg border p-3 text-left transition-colors hover:border-cyan-500/50"
                        >
                          <div>
                            <p className="text-text-theme-primary text-sm font-medium">
                              {unit.name}
                            </p>
                            <p className="text-text-theme-muted mt-1 text-xs">
                              <SmallUnitLine
                                reference={unit.reference}
                                fallback=""
                              />
                            </p>
                          </div>
                          <AddIcon />
                        </button>
                      ))}
                    </div>
                  </section>
                )
              );
            })}
          </div>
        )}
        {pending === 'stock' && (
          <p className="p-3" role="status">
            Loading stock design…
          </p>
        )}
        {loadError && (
          <p className="p-3" role="alert">
            {loadError}
          </p>
        )}
      </Card>

      <Card className="mb-6 p-4">
        <p className="text-text-theme-muted mb-3 text-sm">
          Saved two-legged BattleMechs, vehicles and aircraft from your library
          that can fight.
        </p>
        <SavedDesignPicker
          loadSavedDesignIndex={listQuickGameSavedDesigns}
          battleMechsOnly={false}
          onAdd={(_name, _tonnage, id) => void handleAddDesign(id, 'saved')}
        />
        {pending === 'saved' && (
          <p role="status">Loading saved construction…</p>
        )}
      </Card>

      <div className="flex justify-end">
        <Button
          variant="primary"
          onClick={() => {
            if (!pendingRequest.current) nextStep();
          }}
          disabled={playerUnits.length === 0 || !!pending}
          data-testid="next-step-btn"
        >
          Continue to Configuration
        </Button>
      </div>
    </div>
  );
}
