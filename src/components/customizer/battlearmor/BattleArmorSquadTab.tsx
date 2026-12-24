/**
 * Battle Armor Squad Tab Component
 *
 * Configuration of squad size, armor, and per-trooper equipment.
 */

import React, { useCallback } from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import {
  useBattleArmorStore,
  useBattleArmorStoreApi,
} from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import { parseBattleArmorEquipmentLine } from '@/utils/construction/battlearmor/sourceEquipment';
import { getBattleArmorMaxArmorPoints } from '@/utils/construction/battlearmor/weightClass';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { EquipmentBrowser } from '../equipment/EquipmentBrowser';
import { EditorCard } from '../shared/EditorParts';
import {
  MountedEquipmentCard,
  MountedEquipmentRow,
} from '../shared/MountedEquipment';
import { customizerStyles as cs } from '../styles';
import { BattleArmorMountChoice } from './BattleArmorMountChoice';
import { BattleArmorPipGrid } from './BattleArmorPipGrid';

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
  const squadSize = useBattleArmorStore((s) => s.squadSize);
  const weightClass = useBattleArmorStore((s) => s.weightClass);
  const armorPerTrooper = useBattleArmorStore((s) => s.armorPerTrooper);
  const maxArmorPoints = getBattleArmorMaxArmorPoints(weightClass);
  const armorExceedsCap =
    maxArmorPoints !== undefined && armorPerTrooper > maxArmorPoints;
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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <Input
              variant="compact"
              label="Squad Size"
              data-build-field="ba-squad-size"
              type="number"
              value={squadSize}
              onChange={(e) =>
                !readOnly && setSquadSize(Number(e.target.value))
              }
              disabled={readOnly}
              min={1}
              max={6}
            />
            <p className={cs.text.secondary}>Number of troopers (1-6)</p>
          </div>
          <div>
            <Input
              id="ba-armor-per-trooper"
              variant="compact"
              label="Armor/Trooper"
              type="number"
              value={armorPerTrooper}
              onChange={(e) =>
                !readOnly && setArmorPerTrooper(Number(e.target.value))
              }
              disabled={readOnly}
              min={0}
              max={maxArmorPoints}
              step={1}
              aria-invalid={armorExceedsCap}
            />
            {armorExceedsCap ? (
              <p
                role="alert"
                data-testid="ba-armor-cap-error"
                className="mt-1 text-xs text-red-400"
              >
                Armor per trooper ({armorPerTrooper}) exceeds maximum (
                {maxArmorPoints}) for {weightClass}
              </p>
            ) : (
              <p className={cs.text.secondary}>
                Total squad armor: {squadSize * armorPerTrooper}
                {maxArmorPoints !== undefined
                  ? ` (max ${maxArmorPoints}/trooper)`
                  : ''}
              </p>
            )}
          </div>
        </div>
      </EditorCard>

      <EditorCard title="Mount Options">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <BattleArmorMountChoice kind="ap" readOnly={readOnly} />
          <BattleArmorMountChoice kind="modular" readOnly={readOnly} />
          <Checkbox
            label="Turret Mount"
            checked={hasTurretMount}
            onChange={(next) => !readOnly && setTurretMount(next)}
            disabled={readOnly}
          />
        </div>
      </EditorCard>

      <EditorCard title="Equipment">
        <EquipmentBrowser
          viewOwner={viewOwner}
          unitType={useBattleArmorStore((state) => state.unitType)}
          onAddEquipment={handleAddEquipment}
          className="h-[26rem]"
        />
      </EditorCard>

      <MountedEquipmentCard
        count={equipment.length}
        onClearAll={readOnly ? undefined : clearAllEquipment}
      >
        {equipment.map((item) => {
          const name = smallUnitEquipmentName(
            parseBattleArmorEquipmentLine(item.name, 0).equipName,
            parseBattleArmorEquipmentLine(item.equipmentId, 0).equipName,
          );
          return (
            <MountedEquipmentRow
              key={item.id}
              name={name}
              location={item.location}
              locations={LOCATION_OPTIONS}
              onLocationChange={(location) =>
                updateEquipmentLocation(item.id, location)
              }
              onRemove={() => removeEquipment(item.id)}
              readOnly={readOnly}
            />
          );
        })}
      </MountedEquipmentCard>

      <BattleArmorPipGrid />
    </div>
  );
}
