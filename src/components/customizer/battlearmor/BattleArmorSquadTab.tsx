/**
 * Battle Armor Squad Tab Component
 *
 * Configuration of squad size, armor, and per-trooper equipment.
 */

import React, { useCallback } from 'react';

import { Select } from '@/components/ui/Input';
import {
  useBattleArmorStore,
  useBattleArmorStoreApi,
} from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import { battleArmorBinShots } from '@/utils/construction/battlearmor/binShots';
import { parseBattleArmorEquipmentLine } from '@/utils/construction/battlearmor/sourceEquipment';
import { getBattleArmorMaxArmorPoints } from '@/utils/construction/battlearmor/weightClass';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import {
  CheckField,
  CountField,
  DerivedValue,
  EditorCard,
  FieldGrid,
  SetOnTab,
} from '../shared/EditorParts';
import {
  MountedEquipmentCard,
  MountedEquipmentRow,
} from '../shared/MountedEquipment';
import { BattleArmorPipGrid } from './BattleArmorPipGrid';
import { BattleArmorWeaponLimits } from './BattleArmorWeaponLimits';

const LOCATION_OPTIONS: { value: BattleArmorLocation; label: string }[] = [
  { value: BattleArmorLocation.SQUAD, label: 'Squad' },
  { value: BattleArmorLocation.BODY, label: 'Body' },
  { value: BattleArmorLocation.LEFT_ARM, label: 'Left Arm' },
  { value: BattleArmorLocation.RIGHT_ARM, label: 'Right Arm' },
  { value: BattleArmorLocation.TURRET, label: 'Turret' },
];

interface BattleArmorSquadTabProps {
  readOnly?: boolean;
  className?: string;
}

export function BattleArmorSquadTab({
  readOnly = false,
  className = '',
}: BattleArmorSquadTabProps): React.ReactElement {
  const viewOwner = useBattleArmorStoreApi();
  const unitType = useBattleArmorStore((s) => s.unitType);
  const squadSize = useBattleArmorStore((s) => s.squadSize);
  const weightClass = useBattleArmorStore((s) => s.weightClass);
  const armorPerTrooper = useBattleArmorStore((s) => s.armorPerTrooper);
  const maxArmorPoints = getBattleArmorMaxArmorPoints(weightClass);
  const armorExceedsCap =
    maxArmorPoints !== undefined && armorPerTrooper > maxArmorPoints;
  const hasAPMount = useBattleArmorStore((s) => s.hasAPMount);
  const hasModularMount = useBattleArmorStore((s) => s.hasModularMount);
  const hasTurretMount = useBattleArmorStore((s) => s.hasTurretMount);
  const equipment = useBattleArmorStore((s) => s.equipment);

  const setSquadSize = useBattleArmorStore((s) => s.setSquadSize);
  const setArmorPerTrooper = useBattleArmorStore((s) => s.setArmorPerTrooper);
  const setTurretMount = useBattleArmorStore((s) => s.setTurretMount);
  const addEquipment = useBattleArmorStore((s) => s.addEquipment);
  const removeEquipment = useBattleArmorStore((s) => s.removeEquipment);
  const updateEquipmentLocation = useBattleArmorStore(
    (s) => s.updateEquipmentLocation,
  );
  const setEquipmentShots = useBattleArmorStore((s) => s.setEquipmentShots);
  const clearAllEquipment = useBattleArmorStore((s) => s.clearAllEquipment);

  const handleAddEquipment = useCallback(
    (item: IEquipmentItem) => {
      if (readOnly) return;
      addEquipment(item, BattleArmorLocation.SQUAD);
    },
    [addEquipment, readOnly],
  );

  return (
    <div className={`space-y-6 ${className}`}>
      <EditorCard title="Squad Configuration">
        <FieldGrid>
          <CountField
            label="Squad Size"
            note="Number of troopers (1-6)"
            value={squadSize}
            onChange={(next) => !readOnly && setSquadSize(next)}
            disabled={readOnly}
            min={1}
            max={6}
            inputProps={{ 'data-build-field': 'ba-squad-size' }}
          />
          <CountField
            id="ba-armor-per-trooper"
            label="Armor/Trooper"
            note={`Total squad armor: ${squadSize * armorPerTrooper}${
              maxArmorPoints !== undefined
                ? ` (max ${maxArmorPoints}/trooper)`
                : ''
            }`}
            error={
              armorExceedsCap &&
              `Armor per trooper (${armorPerTrooper}) exceeds maximum (${maxArmorPoints}) for ${weightClass}`
            }
            errorTestId="ba-armor-cap-error"
            value={armorPerTrooper}
            onChange={(next) => !readOnly && setArmorPerTrooper(next)}
            disabled={readOnly}
            min={0}
            max={maxArmorPoints}
          />
        </FieldGrid>
      </EditorCard>

      <EditorCard title="Mount Options">
        <FieldGrid>
          <DerivedValue
            label="Anti-Personnel Mount"
            note={<SetOnTab tab="AP Weapons" />}
          >
            {hasAPMount ? 'Yes' : 'No'}
          </DerivedValue>
          <DerivedValue
            label="Modular Mount"
            note={<SetOnTab tab="Modular Weapons" />}
          >
            {hasModularMount ? 'Yes' : 'No'}
          </DerivedValue>
          <CheckField
            label="Turret Mount"
            checked={hasTurretMount}
            onChange={(next) => !readOnly && setTurretMount(next)}
            disabled={readOnly}
          />
        </FieldGrid>
      </EditorCard>

      <EditorCard title="Equipment">
        <EquipmentBrowser
          viewOwner={viewOwner}
          unitType={unitType}
          onAddEquipment={handleAddEquipment}
          className="h-[26rem]"
        />
      </EditorCard>

      <MountedEquipmentCard
        count={equipment.length}
        onClearAll={readOnly ? undefined : clearAllEquipment}
        footer={<BattleArmorWeaponLimits />}
      >
        {equipment.map((item) => {
          const name = smallUnitEquipmentName(
            parseBattleArmorEquipmentLine(item.name, 0).equipName,
            parseBattleArmorEquipmentLine(item.equipmentId, 0).equipName,
          );
          const bin = battleArmorBinShots(item);
          return (
            <MountedEquipmentRow
              key={item.id}
              name={name}
              catalog={{
                unitType,
                equipmentId: parseBattleArmorEquipmentLine(item.equipmentId, 0)
                  .equipName,
              }}
              location={item.location}
              locations={LOCATION_OPTIONS}
              onLocationChange={(location) =>
                updateEquipmentLocation(item.id, location)
              }
              onRemove={() => removeEquipment(item.id)}
              readOnly={readOnly}
            >
              {bin && (
                <div className="w-24 shrink-0">
                  <Select
                    variant="compact"
                    aria-label={`Shots of ${name}`}
                    value={bin.shots}
                    onChange={(event) =>
                      setEquipmentShots(item.id, Number(event.target.value))
                    }
                    disabled={readOnly}
                  >
                    {bin.choices.map((shots) => (
                      <option key={shots} value={shots}>
                        {shots === 1 ? '1 shot' : `${shots} shots`}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </MountedEquipmentRow>
          );
        })}
      </MountedEquipmentCard>

      <BattleArmorPipGrid />
    </div>
  );
}
