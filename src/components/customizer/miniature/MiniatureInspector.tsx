/**
 * Live miniature beside the editor. It mirrors the unsaved design in the unit
 * store as the user edits, on every tab, and never changes the design itself.
 */
import React, {
  useCallback,
  Suspense,
  lazy,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { IMiniatureCredit } from '@/components/gameplay/miniatureAssets/pack';
import type { VoxelDetail } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { ErrorBoundary } from '@/components/common';
import { getEquipmentNeedingPlacement } from '@/components/customizer/tabs/CriticalSlotsTab.placement';
import { CreditLine } from '@/components/gameplay/miniatureAssets/CreditLine';
import { ModelRotation } from '@/components/gameplay/miniatureWorkshop/ModelRotation';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconButton } from '@/components/ui/IconButton';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useUnitStore } from '@/stores/useUnitStore';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import { loadEditedMiniature } from './loadEditedMiniature';
import styles from './MiniatureInspector.module.css';
import {
  DEFAULT_MINIATURE_ANGLE,
  DEFAULT_MINIATURE_DETAIL,
  MINIATURE_DETAILS,
  MINIATURE_ROTATE_STEP,
  buildEditorMiniatureLoadout,
  countUnassigned,
  describeSelection,
  normalizeMiniatureAngle,
  unassignedMessage,
} from './miniatureInspectorModel';

const EditedMiniature = lazy(loadEditedMiniature);

const MODEL_PANEL_ID = 'customizer-model-panel';

/** Pixels of horizontal drag per degree of rotation on the stage. */
const DRAG_PIXELS_PER_DEGREE = 2;

/** Off by default so the existing workspace is unchanged until asked for. */
export function useMiniaturePanelOpen(): [boolean, () => void] {
  const [open, setOpen] = usePersistedState(
    'mekstation:customizer-model-open',
    false,
  );
  const toggle = useCallback(() => setOpen((value) => !value), [setOpen]);
  return [open, toggle];
}

/**
 * Keeps one wrapper whether or not the model is open, so opening it never
 * remounts the active tab. Closed, the wrapper is display: contents.
 */
export function MiniatureWorkspaceSplit({
  open,
  selectedEquipmentId,
  children,
}: {
  open: boolean;
  selectedEquipmentId: string | null;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className={open ? styles.split : styles.closed}>
      {children}
      {open && (
        <MiniatureInspector
          id={MODEL_PANEL_ID}
          selectedEquipmentId={selectedEquipmentId}
        />
      )}
    </div>
  );
}

export function MiniatureToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label={open ? 'Hide Model' : 'Show Model'}
      aria-controls={open ? MODEL_PANEL_ID : undefined}
      onClick={onToggle}
      className={styles.toggle}
      data-testid="customizer-model-toggle"
    >
      <AppIcon name="mech" size="toolbar" />
      <span className={styles.toggleText}>Model</span>
    </button>
  );
}

function MiniatureInspector({
  id,
  selectedEquipmentId,
}: {
  id: string;
  selectedEquipmentId: string | null;
}): React.ReactElement {
  const chassis = useUnitStore((s) => s.chassis);
  const model = useUnitStore((s) => s.model);
  const name = useUnitStore((s) => s.name);
  const designation = composeUnitName(chassis || 'Unnamed', model);
  const draftName = name?.trim() && name !== chassis ? name : designation;
  const tonnage = useUnitStore((s) => s.tonnage);
  const configuration = useUnitStore((s) => s.configuration);
  const sourceDefinition = useUnitStore((s) => s.sourceDefinition);
  const equipment = useUnitStore((s) => s.equipment);
  const engineType = useUnitStore((s) => s.engineType);
  const engineRating = useUnitStore((s) => s.engineRating);
  const gyroType = useUnitStore((s) => s.gyroType);
  const armActuators = useUnitStore((s) => s.armActuators);
  const cockpitType = useUnitStore((s) => s.cockpitType);

  const [angle, setAngle] = useState(DEFAULT_MINIATURE_ANGLE);
  const [detail, setDetail] = useState<VoxelDetail>(DEFAULT_MINIATURE_DETAIL);
  const [showInternals, setShowInternals] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const drag = useRef<{ x: number; angle: number } | null>(null);
  const [credit, setCredit] = useState<IMiniatureCredit>();
  const [inspectionTarget, setInspectionTarget] =
    useState<HTMLDivElement | null>(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const headingId = useId();
  const bodyId = useId();
  const detailName = useId();
  const creditId = useId();
  const creditView = useRef<HTMLDivElement>(null);
  const creditToggle = useRef<HTMLButtonElement>(null);
  // Another model, none, or a collapsed panel also closes the opened credit.
  const showCreditOf = useCallback((next?: IMiniatureCredit) => {
    setCredit(next);
    setCreditOpen(false);
  }, []);
  // The view stands before the panel in the page, so its button hands the
  // focus over; Tab then reaches the links, and Escape goes back.
  useEffect(() => {
    if (creditOpen) creditView.current?.focus({ preventScroll: true });
  }, [creditOpen]);
  const closeOnEscape = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape' || !creditOpen) return;
    setCreditOpen(false);
    creditToggle.current?.focus({ preventScroll: true });
  };

  const rotate = (next: number) => setAngle(normalizeMiniatureAngle(next));
  const loadout = useMemo(
    () =>
      buildEditorMiniatureLoadout(
        equipment,
        detail,
        showInternals,
        selectedEquipmentId,
      ),
    [equipment, detail, showInternals, selectedEquipmentId],
  );
  const unassigned = useMemo(
    () =>
      countUnassigned(
        getEquipmentNeedingPlacement(
          equipment,
          configuration,
          engineType,
          engineRating,
          gyroType,
          armActuators,
          cockpitType,
          tonnage,
        ),
      ),
    [
      equipment,
      configuration,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      tonnage,
    ],
  );
  const selection = describeSelection(
    equipment.find((item) => item.instanceId === selectedEquipmentId),
  );

  return (
    <>
      {/* Above the panel, over the editor: the model stays whole and no
          control moves. A phone only; beside the workspace the panel shows the
          credit itself. */}
      {creditOpen && credit && (
        <div className={styles.creditDock}>
          <div
            id={creditId}
            ref={creditView}
            tabIndex={-1}
            role="region"
            aria-label="Model Credit"
            className={styles.creditView}
            onKeyDown={closeOnEscape}
          >
            <CreditLine credit={credit} />
          </div>
        </div>
      )}
      <section
        id={id}
        aria-labelledby={headingId}
        className={styles.panel}
        data-collapsed={collapsed || undefined}
        data-testid="customizer-model-panel"
      >
        <header className={styles.header}>
          <div className="min-w-0 flex-1">
            <div className="text-text-theme-secondary flex flex-wrap items-baseline gap-x-2 text-xs">
              <h2 id={headingId}>Live Model</h2>
              <span>{tonnage} t draft</span>
            </div>
            <p className="text-text-theme-primary text-sm font-semibold break-words">
              {draftName}
            </p>
            {chassis && !draftName.includes(designation) && (
              <p className="text-text-theme-secondary text-sm break-words">
                {designation}
              </p>
            )}
          </div>
          {!collapsed && credit && (
            <Button
              ref={creditToggle}
              className={styles.creditToggle}
              aria-label="Model Credit"
              aria-expanded={creditOpen}
              aria-controls={creditOpen ? creditId : undefined}
              onClick={() => setCreditOpen((value) => !value)}
              onKeyDown={closeOnEscape}
            >
              Credit
              <AppIcon
                name={creditOpen ? 'chevron-down' : 'chevron-up'}
                size="inline"
              />
            </Button>
          )}
          <IconButton
            className="border-edge-press border"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            label={collapsed ? 'Expand Model' : 'Collapse Model'}
            icon={collapsed ? 'chevron-up' : 'chevron-down'}
            onClick={() => {
              setCreditOpen(false);
              setCollapsed((value) => !value);
            }}
          />
        </header>
        <p role="status" aria-live="polite" className={styles.notice}>
          {unassignedMessage(unassigned)}
        </p>
        {!collapsed && (
          <div
            ref={setInspectionTarget}
            className={styles.inspection}
            aria-live="polite"
          />
        )}
        {!collapsed && (
          <div id={bodyId} className={styles.body}>
            <div
              className={styles.stage}
              onPointerDown={(event) => {
                // React also bubbles events from the inspection portal. Only
                // capture a drag that started on the actual model surface.
                if (
                  !(event.target instanceof Node) ||
                  !event.currentTarget.contains(event.target)
                )
                  return;
                drag.current = { x: event.clientX, angle };
                event.currentTarget.setPointerCapture?.(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (!drag.current) return;
                rotate(
                  drag.current.angle +
                    (event.clientX - drag.current.x) / DRAG_PIXELS_PER_DEGREE,
                );
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            >
              <ErrorBoundary
                componentName="EditedMiniature"
                fallback={
                  <p className={styles.stageMessage}>
                    The model could not be shown. Editing is unaffected.
                  </p>
                }
              >
                <Suspense
                  fallback={
                    <p className={styles.stageMessage}>Loading model…</p>
                  }
                >
                  <EditedMiniature
                    chassis={chassis}
                    tonnage={tonnage}
                    configuration={configuration}
                    sourceDefinition={sourceDefinition}
                    loadout={loadout}
                    angle={angle}
                    onCredit={showCreditOf}
                    inspectionTarget={inspectionTarget}
                  />
                </Suspense>
              </ErrorBoundary>
            </div>
            <div className={styles.controls}>
              <div className={styles.optionRow}>
                <fieldset className="min-w-0">
                  <legend className="text-text-theme-secondary mb-1 text-sm">
                    Image detail
                  </legend>
                  <div className={styles.segmented}>
                    {MINIATURE_DETAILS.map((value) => (
                      <label key={value} className={styles.segment}>
                        <input
                          type="radio"
                          name={detailName}
                          value={value}
                          checked={detail === value}
                          onChange={() => setDetail(value)}
                          className="sr-only"
                        />
                        <span>{value}×</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Checkbox
                  label="Show Internals"
                  className={styles.checkbox}
                  checked={showInternals}
                  onChange={setShowInternals}
                />
              </div>
              <p className={styles.selection}>
                {selection ?? 'Select a Loadout item.'}
              </p>
            </div>
            <div className={styles.rotation}>
              <ModelRotation
                angle={angle}
                step={MINIATURE_ROTATE_STEP}
                label="Model Angle"
                rotate={rotate}
              />
            </div>
            {credit && (
              <p className={styles.credit}>
                <CreditLine credit={credit} />
              </p>
            )}
          </div>
        )}
      </section>
    </>
  );
}
