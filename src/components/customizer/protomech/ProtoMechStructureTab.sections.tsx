import React from 'react';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { Select } from '@/components/ui/Input';
import { formatTons } from '@/utils/formatting';

import {
  CheckField,
  CountField,
  DerivedValue,
  EditorCard,
  FieldGrid,
} from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import {
  CHASSIS_LABELS,
  type useProtoMechChassisControls,
  type useProtoMechMovementControls,
  type useProtoMechTonnageControls,
} from './ProtoMechStructureTab.logic';

type ChassisControls = ReturnType<typeof useProtoMechChassisControls>;
type TonnageControls = ReturnType<typeof useProtoMechTonnageControls>;
type MovementControls = ReturnType<typeof useProtoMechMovementControls>;

interface ReadOnlyProps {
  readOnly: boolean;
}

function ProtoMechTonnageField({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: TonnageControls;
}): React.ReactElement {
  return (
    <Select
      variant="compact"
      label="Tonnage"
      data-build-field="proto-tonnage"
      value={controls.tonnage}
      onChange={controls.handleTonnageChange}
      disabled={readOnly}
      options={controls.tonnageOptions.map((tonnage) => ({
        value: String(tonnage),
        label: formatTons(tonnage),
      }))}
      error={
        controls.tonnageError &&
        `${controls.tonnageError} Lower Walk MP in Structure or choose a lighter tonnage.`
      }
    />
  );
}

export function ProtoMechChassisSection({
  readOnly,
  chassis,
  tonnage,
}: ReadOnlyProps & {
  chassis: ChassisControls;
  tonnage: TonnageControls;
}): React.ReactElement {
  return (
    <EditorCard title="Chassis">
      <FieldGrid>
        <fieldset>
          <legend className={`${cs.text.label} mb-1`}>Chassis Type</legend>
          <div className={`flex items-center gap-4 ${CONTROL_HEIGHT}`}>
            {chassis.chassisOptions.map((chassisType) => (
              <label
                key={chassisType}
                className={`flex cursor-pointer items-center gap-2 ${CONTROL_HEIGHT}`}
              >
                <input
                  type="radio"
                  name="chassisType"
                  value={chassisType}
                  checked={chassis.chassisType === chassisType}
                  onChange={() => chassis.handleChassisTypeChange(chassisType)}
                  disabled={readOnly}
                  className="accent-accent"
                />
                <span className="text-text-theme-primary text-sm">
                  {CHASSIS_LABELS[chassisType] ?? chassisType}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <ProtoMechTonnageField readOnly={readOnly} controls={tonnage} />
        <DerivedValue label="Weight Class">{tonnage.weightClass}</DerivedValue>
      </FieldGrid>
    </EditorCard>
  );
}

export function ProtoMechMovementSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: MovementControls;
}): React.ReactElement {
  // MML pins a glider's jump spinner at 0 (MovementView.java:265-268); a glider
  // flies on its walk MP. Nothing else locks jump.
  const noJump = !controls.canJump;
  return (
    <EditorCard title="Movement">
      <FieldGrid>
        <CountField
          label="Walk MP"
          note={`Effective Walk: ${controls.effectiveWalk}`}
          value={controls.walkMP}
          onChange={controls.handleWalkMPChange}
          disabled={readOnly}
          min={controls.walkMin}
          max={controls.walkMax}
        />
        <DerivedValue label="Run MP">{controls.runMP}</DerivedValue>
        <CountField
          label="Jump MP"
          note={
            <>
              {controls.isGliderChassis
                ? '(Glider: 0)'
                : `(max ${controls.jumpMax})`}
              {controls.hasPartialWing &&
                ` Effective Jump: ${controls.effectiveJump} (+${controls.effectiveJump - controls.jumpMP} Partial Wing)`}
            </>
          }
          value={controls.jumpMP}
          onChange={controls.handleJumpMPChange}
          disabled={readOnly || noJump}
          min={0}
          max={controls.jumpMax}
        />
        <CheckField
          label="Myomer Booster"
          checked={controls.hasMyomerBooster}
          onChange={controls.handleMyomerBoosterChange}
          disabled={readOnly || controls.isGliderChassis}
        />
      </FieldGrid>
    </EditorCard>
  );
}
