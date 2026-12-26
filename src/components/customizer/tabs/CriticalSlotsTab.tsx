/**
 * Critical Slots Tab Component
 *
 * Displays the critical slots grid for assigning equipment to locations.
 * Layout matches MegaMekLab's diagram style with proper humanoid mech positioning.
 * Equipment selection is managed via the global loadout tray.
 */

import React, { useContext, useEffect } from 'react';

import { MechLocation } from '@/types/construction';

import { ArmActuatorControls } from '../critical-slots/ArmActuatorControls';
import { LocationGrid } from '../critical-slots/LocationGrid';
import { PhoneLocationNavigation } from '../critical-slots/PhoneLocationNavigation';
import { useCriticalSlotOverflow } from '../critical-slots/useCriticalSlotOverflow';
import { CustomizerToolbarContext } from '../CustomizerToolbarContext';
import styles from '../CustomizerWorkbench.module.css';
import { listenForTouchDrag } from '../touchDrag';
import { CriticalSlotsPlaceBanner } from './CriticalSlotsPlaceBanner';
import { useCriticalSlotsTabLogic } from './CriticalSlotsTab.logic';
import { CriticalSlotsToolbar } from './CriticalSlotsToolbar';

interface CriticalSlotsTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Currently selected equipment ID (from loadout tray) */
  selectedEquipmentId?: string | null;
  /** Called when selection should change */
  onSelectEquipment?: (id: string | null) => void;
  /** Additional CSS classes */
  className?: string;
}

/** Record-sheet order: the unit's left side on the viewer's left. */
const PHONE_LOCATION_ORDER = [
  MechLocation.LEFT_ARM,
  MechLocation.LEFT_TORSO,
  MechLocation.HEAD,
  MechLocation.CENTER_TORSO,
  MechLocation.RIGHT_TORSO,
  MechLocation.RIGHT_ARM,
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
];

export function CriticalSlotsTab({
  readOnly = false,
  selectedEquipmentId,
  onSelectEquipment,
  className = '',
}: CriticalSlotsTabProps): React.ReactElement {
  const workbench = useContext(CustomizerToolbarContext);
  // On the page, since the loadout tray is not part of this tab.
  useEffect(listenForTouchDrag, []);
  const {
    locations,
    isBiped,
    placementIssues,
    isSuperheavy,
    unassignedEquipment,
    isOmni,
    autoModeSettings,
    toggleAutoFillUnhittables,
    toggleAutoCompact,
    toggleAutoSort,
    getLocationData,
    getAssignableSlots,
    handleSlotClick,
    handleEquipmentDrop,
    handleEquipmentRemove,
    handleReset,
    handleFill,
    handleCompact,
    handleSort,
    handleEquipmentDragStart,
  } = useCriticalSlotsTabLogic({
    readOnly,
    selectedEquipmentId,
    onSelectEquipment,
  });

  const { rootRef, hasMoreBelow } = useCriticalSlotOverflow(isBiped);

  const renderLocation = (location: MechLocation, hideHeader = false) => (
    <LocationGrid
      key={location}
      location={location}
      hideHeader={hideHeader}
      data={getLocationData(location)}
      selectedEquipmentId={selectedEquipmentId || undefined}
      assignableSlots={getAssignableSlots(location)}
      isOmni={isOmni}
      onSlotClick={(index) => handleSlotClick(location, index)}
      onEquipmentDrop={(index, equipmentId) =>
        handleEquipmentDrop(location, index, equipmentId)
      }
      onEquipmentRemove={(index) => handleEquipmentRemove(location, index)}
      onEquipmentDragStart={handleEquipmentDragStart}
      footer={
        location === MechLocation.LEFT_ARM ||
        location === MechLocation.RIGHT_ARM ? (
          <ArmActuatorControls location={location} readOnly={readOnly} />
        ) : undefined
      }
    />
  );

  return (
    <div
      ref={rootRef}
      className={`bg-surface-deep flex h-full min-h-0 flex-col max-sm:h-auto max-sm:min-h-[calc(100%+var(--workspace-bottom-gap))] ${className}`}
    >
      <CriticalSlotsToolbar
        equipment={[
          ...locations.flatMap((location) =>
            getLocationData(location).slots.flatMap((slot) =>
              [slot, slot.secondary].flatMap((half) =>
                half?.type === 'equipment' && half.name
                  ? [{ category: half.category, name: half.name }]
                  : [],
              ),
            ),
          ),
          ...unassignedEquipment,
        ]}
        hasMoreLocationsBelow={hasMoreBelow}
        caption={
          isBiped
            ? 'Matches the record sheet · left side on the left'
            : undefined
        }
        autoFillUnhittables={autoModeSettings.autoFillUnhittables}
        autoCompact={autoModeSettings.autoCompact}
        autoSort={autoModeSettings.autoSort}
        onAutoFillToggle={toggleAutoFillUnhittables}
        onAutoCompactToggle={toggleAutoCompact}
        onAutoSortToggle={toggleAutoSort}
        onFill={handleFill}
        onCompact={handleCompact}
        onSort={handleSort}
        onReset={handleReset}
        readOnly={readOnly}
        placementIssues={placementIssues}
        onSelectIssue={(id) => {
          onSelectEquipment?.(id);
          workbench?.requestLoadout();
        }}
        notice={
          isSuperheavy
            ? 'Ammunition that shares a slot stays together, but this editor cannot pair more. Place equipment in separate empty slots.'
            : undefined
        }
      />

      <CriticalSlotsPlaceBanner
        unassignedEquipment={unassignedEquipment}
        selectedEquipmentId={selectedEquipmentId}
        readOnly={readOnly}
        onSelectEquipment={onSelectEquipment}
      />

      {!isBiped && (
        <div
          className="min-h-0 flex-1 overflow-y-auto p-3"
          role="region"
          aria-label="Critical slot locations"
          tabIndex={0}
        >
          <div className="grid grid-cols-1 items-start gap-3 min-[480px]:grid-cols-2 min-[720px]:grid-cols-3 xl:grid-cols-4">
            {locations.map((location) => renderLocation(location))}
          </div>
        </div>
      )}
      {isBiped && (
        <>
          {/* Phones: the location grows with the page, so every slot is
              reachable by scrolling the page, not a nested scroll box. Its
              end padding matches the Loadout bar's height, so the last slot
              scrolls fully clear of the fade and the bar. */}
          <div className="relative flex min-h-0 flex-1 flex-col max-sm:flex-none lg:hidden">
            <div
              className="min-h-0 flex-1 overflow-y-auto p-2 max-sm:flex-none max-sm:overflow-visible max-sm:pb-[var(--loadout-bar-height,45px)]"
              data-testid="critical-slots-grid-mobile"
              role="region"
              aria-label="Critical slot locations"
              tabIndex={0}
            >
              <PhoneLocationNavigation
                selectedEquipmentId={selectedEquipmentId}
                locations={PHONE_LOCATION_ORDER}
                getLocationData={getLocationData}
                getAssignableSlots={getAssignableSlots}
                renderLocation={renderLocation}
              />
              <div className="hidden grid-cols-2 items-start gap-3 min-[720px]:grid-cols-3 sm:grid">
                {PHONE_LOCATION_ORDER.map((location) =>
                  renderLocation(location),
                )}
              </div>
            </div>
            {/* Phones: a fade pinned to the bottom of the visible page, just
                above the Loadout bar, so a slot cut by the screen edge reads
                as continuing below, not clipped. Tablets get the toolbar's
                "Scroll for more locations" text instead. */}
            <div
              aria-hidden="true"
              data-testid="critical-slots-end-fade"
              className="pointer-events-none sticky bottom-0 -mt-8 h-8 shrink-0 bg-gradient-to-b from-transparent to-[var(--surface-deep)] sm:hidden"
            />
          </div>
          <div
            className={`${styles.criticalDesktopViewport} hidden min-h-0 flex-1 overflow-y-auto px-3 py-2 lg:block`}
            data-testid="critical-slots-grid-desktop"
            role="region"
            aria-label="Critical slot locations"
            tabIndex={0}
          >
            <div className={styles.criticalDesktopGrid}>
              {renderLocation(MechLocation.LEFT_ARM)}
              {renderLocation(MechLocation.LEFT_TORSO)}
              <div className={styles.criticalCenterColumn}>
                {renderLocation(MechLocation.HEAD)}
                {renderLocation(MechLocation.CENTER_TORSO)}
              </div>
              {renderLocation(MechLocation.RIGHT_TORSO)}
              {renderLocation(MechLocation.RIGHT_ARM)}
              <div className={styles.criticalLeftLeg}>
                {renderLocation(MechLocation.LEFT_LEG)}
              </div>
              <div className={styles.criticalRightLeg}>
                {renderLocation(MechLocation.RIGHT_LEG)}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
