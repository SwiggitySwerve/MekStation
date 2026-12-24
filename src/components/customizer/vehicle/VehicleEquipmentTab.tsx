import React, { useCallback, useMemo } from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { useVehicleStore } from '@/stores/useVehicleStore';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import { ReadOnlyNotice } from '../shared/EditorParts';
import {
  MountedEquipmentCard,
  MountedEquipmentRow,
} from '../shared/MountedEquipment';
import { customizerStyles as cs } from '../styles';
import { useVehicleWeightHeading } from './vehicleCheckFeedback';

const VEHICLE_LOCATION_OPTIONS: { value: VehicleLocation; label: string }[] = [
  { value: VehicleLocation.FRONT, label: 'Front' },
  { value: VehicleLocation.LEFT, label: 'Left' },
  { value: VehicleLocation.RIGHT, label: 'Right' },
  { value: VehicleLocation.REAR, label: 'Rear' },
  { value: VehicleLocation.TURRET, label: 'Turret' },
  { value: VehicleLocation.BODY, label: 'Body' },
];

const VTOL_LOCATION_OPTIONS: {
  value: VehicleLocation | VTOLLocation;
  label: string;
}[] = [
  { value: VehicleLocation.FRONT, label: 'Front' },
  { value: VehicleLocation.LEFT, label: 'Left' },
  { value: VehicleLocation.RIGHT, label: 'Right' },
  { value: VehicleLocation.REAR, label: 'Rear' },
  { value: VehicleLocation.TURRET, label: 'Chin Turret' },
  { value: VehicleLocation.BODY, label: 'Body' },
  { value: VTOLLocation.ROTOR, label: 'Rotor' },
];

interface VehicleEquipmentTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

/**
 * Vehicle equipment management tab
 */
export function VehicleEquipmentTab({
  readOnly = false,
  className = '',
}: VehicleEquipmentTabProps): React.ReactElement {
  // Get state from store
  const unitType = useVehicleStore((state) => state.unitType);
  const unitId = useVehicleStore((s) => s.id);
  const motionType = useVehicleStore((s) => s.motionType);
  const turret = useVehicleStore((s) => s.turret);
  const equipment = useVehicleStore((s) => s.equipment);

  // Get actions from store
  const addEquipment = useVehicleStore((s) => s.addEquipment);
  const removeEquipment = useVehicleStore((s) => s.removeEquipment);
  const updateEquipmentLocation = useVehicleStore(
    (s) => s.updateEquipmentLocation,
  );
  const setEquipmentRearMounted = useVehicleStore(
    (s) => s.setEquipmentRearMounted,
  );
  const clearAllEquipment = useVehicleStore((s) => s.clearAllEquipment);

  // Derived state
  const isVTOL = motionType === GroundMotionType.VTOL;
  const hasTurret = turret !== null;

  // Build location options based on vehicle type
  const locationOptions = useMemo(() => {
    const baseOptions = isVTOL
      ? VTOL_LOCATION_OPTIONS
      : VEHICLE_LOCATION_OPTIONS;
    // Filter out turret if no turret configured
    return baseOptions.filter(
      (opt) => opt.value !== VehicleLocation.TURRET || hasTurret,
    );
  }, [isVTOL, hasTurret]);

  // Handlers
  const handleAddEquipment = useCallback(
    (item: IEquipmentItem) => {
      if (readOnly) return;
      // Add to BODY by default, not turret mounted
      addEquipment(item, VehicleLocation.BODY, false);
    },
    [addEquipment, readOnly],
  );

  const handleRemoveEquipment = useCallback(
    (instanceId: string) => {
      if (readOnly) return;
      removeEquipment(instanceId);
    },
    [removeEquipment, readOnly],
  );

  const handleLocationChange = useCallback(
    (instanceId: string, newLocation: VehicleLocation | VTOLLocation) => {
      if (readOnly) return;
      // If moving to turret, mark as turret mounted
      const isTurretMounted = newLocation === VehicleLocation.TURRET;
      updateEquipmentLocation(instanceId, newLocation, isTurretMounted);
    },
    [updateEquipmentLocation, readOnly],
  );

  const handleRearMountedChange = useCallback(
    (instanceId: string, isRearMounted: boolean) => {
      if (readOnly) return;
      setEquipmentRearMounted(instanceId, isRearMounted);
    },
    [setEquipmentRearMounted, readOnly],
  );

  const weightProblem = useVehicleWeightHeading('equipment');

  return (
    <div
      className={`flex h-full flex-col gap-4 ${className}`}
      data-testid="vehicle-equipment-tab"
    >
      {weightProblem && (
        <p className={`${cs.text.valueNegative} text-[0.8125rem]`}>
          {weightProblem}
        </p>
      )}
      {/* Equipment Browser Section */}
      <div
        className="min-h-[26rem] flex-1"
        data-testid="vehicle-equipment-browser"
      >
        <EquipmentBrowser
          unitType={unitType}
          key={unitId}
          readOnly={readOnly}
          addHint="Added to Body. Choose a mounting location in the loadout."
          onAddEquipment={handleAddEquipment}
          className="h-full"
        />
      </div>

      <MountedEquipmentCard
        data-testid="vehicle-mounted-equipment"
        count={equipment.length}
        onClearAll={readOnly ? undefined : clearAllEquipment}
      >
        {equipment.map((item) => (
          <MountedEquipmentRow
            key={item.id}
            name={item.name}
            catalog={{ unitType, equipmentId: item.equipmentId }}
            tags={
              <>
                {item.isTurretMounted && hasTurret && (
                  <span className="text-amber-400">Turret</span>
                )}
                {item.isRearMounted && (
                  <span className="text-cyan-400">Rear-Facing</span>
                )}
              </>
            }
            location={item.location}
            locations={locationOptions}
            onLocationChange={(location) =>
              handleLocationChange(
                item.id,
                location as VehicleLocation | VTOLLocation,
              )
            }
            onRemove={() => handleRemoveEquipment(item.id)}
            readOnly={readOnly}
          >
            {/* Rear Mounted Toggle (for weapons) */}
            <Checkbox
              label="Rear"
              checked={item.isRearMounted}
              onChange={(checked) => handleRearMountedChange(item.id, checked)}
              disabled={readOnly}
            />
          </MountedEquipmentRow>
        ))}
      </MountedEquipmentCard>

      {readOnly && <ReadOnlyNotice unit="vehicle" />}
    </div>
  );
}
