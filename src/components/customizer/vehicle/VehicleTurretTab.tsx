import React, { useCallback, useMemo } from 'react';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Input';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  ITurretConfiguration,
  IVehicleMountedEquipment,
  TurretType,
} from '@/types/unit/VehicleInterfaces';

import { ReadOnlyNotice } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { VehicleTurretFigures } from './VehicleTurretFigures';

interface VehicleTurretTabProps {
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional CSS classes */
  className?: string;
}

type TurretOption = { value: TurretType; label: string; description: string };
type SelectHandler = (e: React.ChangeEvent<HTMLSelectElement>) => void;
type EquipmentAction = (instanceId: string) => void;
type TurretStats = {
  equipmentCount: number;
};
type SecondaryProps = {
  hasSecondaryTurret: boolean;
  onSecondaryTurretToggle: (enabled: boolean) => void;
  onSecondaryTurretTypeChange: SelectHandler;
  readOnly: boolean;
  secondaryTurret: ITurretConfiguration | null;
  secondaryTurretTypeOptions: TurretOption[];
};
type ConfigProps = SecondaryProps & {
  isVTOL: boolean;
  canHaveSecondaryTurret: boolean;
  onTurretTypeChange: SelectHandler;
  stats: TurretStats;
  turret: ITurretConfiguration | null;
  turretOptions: TurretOption[];
};
type WeaponsProps = {
  hasTurret: boolean;
  nonTurretEquipment: IVehicleMountedEquipment[];
  onAddToTurret: EquipmentAction;
  onRemoveFromTurret: EquipmentAction;
  readOnly: boolean;
  turretEquipment: IVehicleMountedEquipment[];
};
type RowProps = { item: IVehicleMountedEquipment; readOnly: boolean };

const TURRET_TYPE_OPTIONS: TurretOption[] = [
  {
    value: TurretType.NONE,
    label: 'No Turret',
    description: 'Fixed weapon mounts only',
  },
  {
    value: TurretType.SINGLE,
    label: 'Single Turret',
    description: '360\u00b0 rotation for weapons',
  },
  {
    value: TurretType.DUAL,
    label: 'Dual Turret',
    description: 'Two independent turrets',
  },
  {
    value: TurretType.CHIN,
    label: 'Chin Turret (VTOL)',
    description: 'Forward-facing VTOL turret',
  },
];

function getTurretOptions(isVTOL: boolean): TurretOption[] {
  if (isVTOL)
    return TURRET_TYPE_OPTIONS.filter(
      (opt) => opt.value === TurretType.NONE || opt.value === TurretType.CHIN,
    );
  return TURRET_TYPE_OPTIONS.filter((opt) => opt.value !== TurretType.CHIN);
}

function getSecondaryTurretTypeOptions(): TurretOption[] {
  return TURRET_TYPE_OPTIONS.filter(
    (opt) => opt.value !== TurretType.CHIN && opt.value !== TurretType.NONE,
  );
}

function SecondaryTurretControl({
  hasSecondaryTurret,
  onSecondaryTurretToggle,
  onSecondaryTurretTypeChange,
  readOnly,
  secondaryTurret,
  secondaryTurretTypeOptions,
}: SecondaryProps) {
  return (
    <div className="mb-4">
      <Checkbox
        label="Secondary Turret"
        checked={hasSecondaryTurret}
        onChange={onSecondaryTurretToggle}
        disabled={readOnly}
        data-testid="vehicle-secondary-turret-toggle"
        aria-label="Enable secondary turret"
      />
      {hasSecondaryTurret && (
        <div className="mt-2">
          <Select
            variant="compact"
            label="Secondary Turret Type"
            value={secondaryTurret?.type ?? TurretType.SINGLE}
            onChange={onSecondaryTurretTypeChange}
            disabled={readOnly}
            options={secondaryTurretTypeOptions}
            data-testid="vehicle-secondary-turret-type"
          />
        </div>
      )}
    </div>
  );
}

function TurretStat({
  children,
  label,
}: React.PropsWithChildren<{ label: string }>) {
  return (
    <div>
      <span className={cs.text.label}>{label}:</span>
      <span className={`${cs.text.value} ml-2`}>{children}</span>
    </div>
  );
}

function TurretStatsPanel({
  stats,
  turret,
}: {
  stats: TurretStats;
  turret: ITurretConfiguration;
}) {
  return (
    <div className={`${cs.panel.summary} mb-4`}>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <TurretStat label="Rotation Arc">
          {turret.rotationArc}
          {'\u00b0'}
        </TurretStat>
        <TurretStat label="Items Mounted">{stats.equipmentCount}</TurretStat>
      </div>
    </div>
  );
}

function TurretWeightInfo() {
  return (
    <div className="text-text-theme-secondary bg-surface-raised/30 rounded p-2 text-xs">
      <p className="text-text-theme-primary mb-1 font-medium">Turret Weight</p>
      <p>
        A turret is limited only by the vehicle&apos;s available weight. The
        mechanism uses qualifying equipment, excluding ammunition, rounded up to
        half a ton for each turret. Explicit Omni allowances charge
        independently; negative source values are unassigned.
      </p>
    </div>
  );
}

function TurretConfigurationSection({
  isVTOL,
  canHaveSecondaryTurret,
  hasSecondaryTurret,
  onSecondaryTurretToggle,
  onSecondaryTurretTypeChange,
  onTurretTypeChange,
  readOnly,
  secondaryTurret,
  secondaryTurretTypeOptions,
  stats,
  turret,
  turretOptions,
}: ConfigProps) {
  return (
    <section>
      <h3 className={cs.text.sectionTitle}>Turret Configuration</h3>
      <div className="mb-4">
        <Select
          variant="compact"
          label="Turret Type"
          description={
            turretOptions.find((o) => o.value === turret?.type)?.description
          }
          value={turret?.type ?? TurretType.NONE}
          onChange={onTurretTypeChange}
          disabled={readOnly}
          options={turretOptions}
        />
      </div>
      {canHaveSecondaryTurret && (
        <SecondaryTurretControl
          hasSecondaryTurret={hasSecondaryTurret}
          onSecondaryTurretToggle={onSecondaryTurretToggle}
          onSecondaryTurretTypeChange={onSecondaryTurretTypeChange}
          readOnly={readOnly}
          secondaryTurret={secondaryTurret}
          secondaryTurretTypeOptions={secondaryTurretTypeOptions}
        />
      )}
      {turret ? (
        <>
          <TurretStatsPanel turret={turret} stats={stats} />
          <TurretWeightInfo />
        </>
      ) : (
        <EmptyState
          title="No turret configured"
          message="Select a turret type above to enable turret weapon mounting"
        />
      )}
      <VehicleTurretFigures isVTOL={isVTOL} />
    </section>
  );
}

function TurretWeaponsSection({
  hasTurret,
  nonTurretEquipment,
  onAddToTurret,
  onRemoveFromTurret,
  readOnly,
  turretEquipment,
}: WeaponsProps) {
  return (
    <section>
      <h3 className={cs.text.sectionTitle}>Turret Weapons</h3>
      {!hasTurret || turretEquipment.length === 0 ? (
        <EmptyState
          title={
            hasTurret ? 'No weapons in turret' : 'Configure a turret first'
          }
          message={
            hasTurret
              ? 'Move weapons from the list below or add equipment in the Equipment tab'
              : undefined
          }
        />
      ) : (
        <div className="mb-4 space-y-2">
          {turretEquipment.map((item) => (
            <TurretEquipmentRow
              key={item.id}
              item={item}
              readOnly={readOnly}
              onRemove={onRemoveFromTurret}
            />
          ))}
        </div>
      )}
      {hasTurret && nonTurretEquipment.length > 0 && (
        <div className="mt-4">
          <h4 className="text-text-theme-secondary mb-2 text-sm font-medium">
            Available Equipment
          </h4>
          <div className="max-h-40 space-y-1 overflow-auto">
            {nonTurretEquipment.map((item) => (
              <AvailableEquipmentRow
                key={item.id}
                item={item}
                readOnly={readOnly}
                onAddToTurret={onAddToTurret}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function VehicleTurretTab({
  readOnly = false,
  className = '',
}: VehicleTurretTabProps): React.ReactElement {
  const motionType = useVehicleStore((s) => s.motionType);
  const turret = useVehicleStore((s) => s.turret);
  const secondaryTurret = useVehicleStore((s) => s.secondaryTurret);
  const equipment = useVehicleStore((s) => s.equipment);
  const setTurretType = useVehicleStore((s) => s.setTurretType);
  const setHasSecondaryTurret = useVehicleStore((s) => s.setHasSecondaryTurret);
  const setSecondaryTurretType = useVehicleStore(
    (s) => s.setSecondaryTurretType,
  );
  const updateEquipmentLocation = useVehicleStore(
    (s) => s.updateEquipmentLocation,
  );

  const isVTOL = motionType === GroundMotionType.VTOL;
  const hasTurret = turret !== null;
  const hasSecondaryTurret = secondaryTurret !== null;
  const turretOptions = useMemo(() => getTurretOptions(isVTOL), [isVTOL]);
  const turretEquipment = useMemo(
    () => equipment.filter((e) => e.isTurretMounted),
    [equipment],
  );
  const nonTurretEquipment = useMemo(
    () => equipment.filter((e) => !e.isTurretMounted),
    [equipment],
  );
  const secondaryTurretTypeOptions = useMemo(getSecondaryTurretTypeOptions, []);
  const stats = useMemo<TurretStats>(
    () => ({ equipmentCount: turretEquipment.length }),
    [turretEquipment.length],
  );

  const handleTurretTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (readOnly) return;
      setTurretType(e.target.value as TurretType);
    },
    [setTurretType, readOnly],
  );
  const handleSecondaryTurretTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      if (readOnly) return;
      setSecondaryTurretType(e.target.value as TurretType);
    },
    [setSecondaryTurretType, readOnly],
  );
  const handleMoveToTurret = useCallback(
    (instanceId: string) => {
      if (readOnly || !hasTurret) return;
      updateEquipmentLocation(instanceId, VehicleLocation.TURRET, true);
    },
    [updateEquipmentLocation, readOnly, hasTurret],
  );
  const handleRemoveFromTurret = useCallback(
    (instanceId: string) => {
      if (readOnly) return;
      updateEquipmentLocation(instanceId, VehicleLocation.BODY, false);
    },
    [updateEquipmentLocation, readOnly],
  );

  return (
    <div className={`${cs.panel.main} ${className}`}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TurretConfigurationSection
          isVTOL={isVTOL}
          canHaveSecondaryTurret={!isVTOL && hasTurret}
          hasSecondaryTurret={hasSecondaryTurret}
          onSecondaryTurretToggle={setHasSecondaryTurret}
          onSecondaryTurretTypeChange={handleSecondaryTurretTypeChange}
          onTurretTypeChange={handleTurretTypeChange}
          readOnly={readOnly}
          secondaryTurret={secondaryTurret}
          secondaryTurretTypeOptions={secondaryTurretTypeOptions}
          stats={stats}
          turret={turret}
          turretOptions={turretOptions}
        />
        <TurretWeaponsSection
          hasTurret={hasTurret}
          nonTurretEquipment={nonTurretEquipment}
          onAddToTurret={handleMoveToTurret}
          onRemoveFromTurret={handleRemoveFromTurret}
          readOnly={readOnly}
          turretEquipment={turretEquipment}
        />
      </div>
      {readOnly && <ReadOnlyNotice unit="vehicle" className="mt-4" />}
    </div>
  );
}

function TurretEquipmentRow({
  item,
  onRemove,
  readOnly,
}: RowProps & { onRemove: EquipmentAction }) {
  return (
    <div className="flex items-center gap-2 rounded border border-amber-700/50 bg-amber-900/20 px-2 py-1">
      <div className="min-w-0 flex-1">
        <span className="text-text-theme-primary block truncate text-sm">
          {item.name}
        </span>
        {item.isRearMounted && (
          <span className="text-xs text-cyan-400">Rear-Facing</span>
        )}
      </div>
      <Button
        type="button"
        size="compact"
        onClick={() => onRemove(item.id)}
        disabled={readOnly}
        title="Remove from turret"
      >
        Remove
      </Button>
    </div>
  );
}

function AvailableEquipmentRow({
  item,
  onAddToTurret,
  readOnly,
}: RowProps & { onAddToTurret: EquipmentAction }) {
  return (
    <div className="bg-surface-raised/30 flex items-center gap-2 rounded p-1.5 text-sm">
      <div className="min-w-0 flex-1">
        <span className="text-text-theme-secondary block truncate">
          {item.name}
        </span>
        <span className="text-text-theme-secondary/70 text-xs">
          {item.location}
        </span>
      </div>
      <Button
        type="button"
        size="compact"
        variant="primary"
        onClick={() => onAddToTurret(item.id)}
        disabled={readOnly}
        title="Move to turret"
      >
        + Turret
      </Button>
    </div>
  );
}
