import { useEffect, useId, useRef, useState } from 'react';

import type { IQuickGameUnit } from '@/types/quickgame';

import { AppearanceSelect } from '@/components/gameplay/miniatureAssets/AppearanceSelect';
import { availableModels } from '@/components/gameplay/miniatureAssets/catalog';
import {
  ForcePaint,
  ForcePaintSummary,
} from '@/components/gameplay/miniatureAssets/ForcePaint';
import { SmallUnitLine } from '@/components/gameplay/smallUnitLine';
import {
  Button,
  Card,
  Disclosure,
  IconButton,
  LoadingState,
  Notice,
  Select,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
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

import { ForcePaintPreview } from './ForcePaintPreview';
import { QuickGameModels } from './QuickGameModels';
import {
  DEMO_UNITS,
  loadQuickGameStockDesign,
  SMALL_STARTER_SECTIONS,
} from './quickGameSetup.helpers';

const PILOT_SKILLS = [
  { value: '3/4', label: 'Elite (3/4)' },
  { value: '4/5', label: 'Regular (4/5)' },
  { value: '5/6', label: 'Green (5/6)' },
];

/** Platoons and squads have no tonnage to show and no miniature to choose. */
function isSmallUnit(reference: string): boolean {
  return !!infantryKind({ unitType: parseUnitReference(reference).family });
}

function PaintOptions({
  preview,
}: {
  readonly preview: IQuickGameUnit | undefined;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Disclosure
      data-testid="force-paint-options"
      open={open}
      onOpenChange={setOpen}
      title={
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          <span className="text-text-theme-primary font-semibold">
            Force Paint
          </span>
          {!open && <ForcePaintSummary />}
        </span>
      }
    >
      {open && (
        <div className="flex flex-wrap items-start gap-2 sm:gap-4">
          {preview && <ForcePaintPreview unit={preview} />}
          <div className="min-w-0 flex-[1_1_16rem]">
            <ForcePaint compact />
          </div>
        </div>
      )}
    </Disclosure>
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

  const playerUnits = game?.playerForce.units ?? [];
  // Only the first eligible unit gets a live preview in the open paint editor.
  const preview = playerUnits.find(
    (unit) =>
      !isSmallUnit(unit.sourceUnitId) &&
      availableModels(unit.sourceUnitId, unit.tonnage).length > 0,
  );
  const forceId = useId();
  const reasonId = useId();
  const reason = pending
    ? 'Wait for the unit to finish loading.'
    : playerUnits.length === 0
      ? 'Add a unit to continue.'
      : undefined;

  return (
    <div className="mx-auto max-w-4xl p-4 [&_:focus]:scroll-mt-32">
      <h2 className="sr-only">Select Your Units</h2>
      <p className="text-text-theme-secondary text-sm">
        Your opponent matches your total Battle Value (BV).
      </p>

      <section
        aria-labelledby={forceId}
        className="bg-surface-deep sticky top-0 z-10 flex items-center justify-between gap-3 py-3"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h3 id={forceId} className="text-text-theme-primary text-section">
            Your Force
          </h3>
          <div
            className="text-text-theme-secondary text-sm tabular-nums"
            aria-live="polite"
          >
            <span className="text-cyan-400">
              {game?.playerForce.totalBV.toLocaleString()} BV
            </span>
            {' · '}
            {game?.playerForce.totalTonnage} tons
          </div>
          {reason && (
            <span className="text-text-theme-secondary text-sm" id={reasonId}>
              {reason}
            </span>
          )}
        </div>
        <Button
          variant="primary"
          className="shrink-0"
          rightIcon={<AppIcon name="arrow-right" size="inline" />}
          onClick={() => {
            if (!pendingRequest.current) nextStep();
          }}
          disabled={!!reason}
          aria-describedby={reason ? reasonId : undefined}
          data-testid="next-step-btn"
        >
          Continue
        </Button>
      </section>

      {playerUnits.map((unit) => (
        <div
          key={unit.instanceId}
          className="border-edge-box grid items-center gap-3 border-t py-3 md:grid-cols-2"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-[1_1_8rem]">
              <p className="text-text-theme-primary text-card wrap-anywhere">
                {unit.name}
              </p>
              <div className="text-text-theme-secondary flex flex-wrap gap-x-3 text-sm tabular-nums">
                <span>
                  <SmallUnitLine
                    reference={unit.sourceUnitId}
                    fallback={`${unit.tonnage}t`}
                  />
                </span>
                <span>{unit.bv.toLocaleString()} BV</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-36">
                <Select
                  variant="compact"
                  aria-label={'Pilot skill for ' + unit.name}
                  value={`${unit.gunnery}/${unit.piloting}`}
                  onChange={(e) => {
                    const [g, p] = e.target.value.split('/').map(Number);
                    updateUnitSkills(unit.instanceId, g, p);
                  }}
                  options={PILOT_SKILLS}
                />
              </div>
              <IconButton
                icon="close"
                iconSize="inline"
                label="Remove unit"
                onClick={() => removeUnit(unit.instanceId)}
                className="!text-red-400 hover:!text-red-300"
              />
            </div>
          </div>
          {!isSmallUnit(unit.sourceUnitId) && (
            <div className="min-w-0 empty:hidden md:pointer-fine:[&_select]:min-h-8">
              <AppearanceSelect
                designId={unit.sourceUnitId}
                tonnage={unit.tonnage}
                unit={unit.name}
              />
            </div>
          )}
        </div>
      ))}
      <PaintOptions preview={preview} />

      <Card className="my-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-text-theme-primary text-card">
            {browse ? 'Units with 3D models' : 'Available Units'}
          </h3>
          <Button type="button" onClick={() => setBrowse(!browse)}>
            {browse ? 'Show Starter Units' : 'Browse 3D Models'}
          </Button>
        </div>

        {browse ? (
          <QuickGameModels
            onAdd={(id) => void handleAddDesign(id, 'stock')}
            pending={!!pending}
          />
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <h4 className="text-text-theme-primary col-span-full text-sm font-semibold">
              BattleMechs
            </h4>
            {DEMO_UNITS.map((unit) => (
              <button
                key={unit.sourceUnitId}
                onClick={() => addUnit(unit)}
                className="hover:bg-surface-raised border-edge-press bg-surface-base rounded-control flex items-center justify-between border p-3 text-left transition-colors hover:border-cyan-500/50"
              >
                <div>
                  <p className="text-text-theme-primary text-sm font-semibold">
                    {unit.name}
                  </p>
                  <div className="text-text-theme-secondary flex items-center gap-3 text-sm tabular-nums">
                    <span>{unit.tonnage}t</span>
                    <span>{unit.bv.toLocaleString()} BV</span>
                  </div>
                </div>
                <AppIcon name="add" className="text-cyan-400" />
              </button>
            ))}
            {SMALL_STARTER_SECTIONS.map(({ title, units }) => {
              const open = units.filter((unit) =>
                isSkirmishFamily(unit.family),
              );
              return (
                open.length > 0 && (
                  <section key={title} className="col-span-full">
                    <h4 className="text-text-theme-primary mb-2 text-sm font-semibold">
                      {title}
                    </h4>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                      {open.map((unit) => (
                        <button
                          key={unit.reference}
                          onClick={() =>
                            void handleAddDesign(unit.reference, 'stock')
                          }
                          className="hover:bg-surface-raised border-edge-press bg-surface-base rounded-control flex items-center justify-between border p-3 text-left transition-colors hover:border-cyan-500/50"
                        >
                          <div>
                            <p className="text-text-theme-primary text-sm font-semibold">
                              {unit.name}
                            </p>
                            <p className="text-text-theme-secondary text-sm">
                              <SmallUnitLine
                                reference={unit.reference}
                                fallback={unit.line ?? ''}
                              />
                            </p>
                          </div>
                          <AppIcon name="add" className="text-cyan-400" />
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
          <LoadingState message="Loading stock design…" />
        )}
        <Notice className="m-3">{loadError}</Notice>
      </Card>

      <Card>
        <p className="text-text-theme-muted mb-3 text-sm">
          Saved BattleMechs, vehicles, aircraft, infantry, battle armor and
          ProtoMechs from your library that can fight.
        </p>
        <SavedDesignPicker
          loadSavedDesignIndex={listQuickGameSavedDesigns}
          onAdd={(_name, _tonnage, id) => void handleAddDesign(id, 'saved')}
        />
        {pending === 'saved' && (
          <LoadingState message="Loading saved construction…" />
        )}
      </Card>
    </div>
  );
}
