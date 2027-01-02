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
import { AppIcon } from '@/components/ui/AppIcon';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useUnitStore } from '@/stores/useUnitStore';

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
          <div className="min-w-0">
            <h2 id={headingId} className={styles.title}>
              Live Model
            </h2>
            <p className={styles.subtitle}>
              {chassis || 'Unnamed'} · {tonnage} t · Unsaved edits shown
            </p>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            aria-label={collapsed ? 'Expand Model' : 'Collapse Model'}
            onClick={() => setCollapsed((value) => !value)}
          >
            <AppIcon
              name={collapsed ? 'chevron-up' : 'chevron-down'}
              size="control"
            />
          </button>
        </header>
        <p role="status" aria-live="polite" className={styles.notice}>
          {unassignedMessage(unassigned)}
        </p>
        {!collapsed && (
          <div id={bodyId} className={styles.body}>
            <div
              className={styles.stage}
              onPointerDown={(event) => {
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
                  />
                </Suspense>
              </ErrorBoundary>
              {credit && (
                <button
                  ref={creditToggle}
                  type="button"
                  className={styles.creditToggle}
                  aria-label="Model Credit"
                  aria-expanded={creditOpen}
                  aria-controls={creditOpen ? creditId : undefined}
                  // Or the stage would take the press as the start of a turn.
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => setCreditOpen((value) => !value)}
                  onKeyDown={closeOnEscape}
                >
                  <span>
                    <span className={styles.creditModel}>Model </span>Credit
                  </span>
                  <AppIcon
                    name={creditOpen ? 'chevron-down' : 'chevron-up'}
                    size="control"
                  />
                </button>
              )}
            </div>
            <p className={styles.selection}>
              {selection ?? 'Select an item in the loadout to highlight it.'}
            </p>
            <div className={styles.controls}>
              <div className={styles.rotateRow}>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Rotate Left"
                  onClick={() => rotate(angle - MINIATURE_ROTATE_STEP)}
                >
                  <AppIcon name="chevron-left" size="control" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={angle}
                  aria-label="Model Angle"
                  aria-valuetext={`${angle} degrees`}
                  className={styles.slider}
                  onChange={(event) => rotate(Number(event.target.value))}
                />
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Rotate Right"
                  onClick={() => rotate(angle + MINIATURE_ROTATE_STEP)}
                >
                  <AppIcon name="chevron-right" size="control" />
                </button>
              </div>
              <div className={styles.optionRow}>
                <fieldset className={styles.segmented}>
                  <legend className="sr-only">Model Detail</legend>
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
                </fieldset>
                <label className={styles.checkbox}>
                  <input
                    type="checkbox"
                    checked={showInternals}
                    onChange={(event) => setShowInternals(event.target.checked)}
                  />
                  <span>Show Internals</span>
                </label>
              </div>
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
