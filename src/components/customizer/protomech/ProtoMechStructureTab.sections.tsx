import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input, Select } from '@/components/ui/Input';
import { formatTons } from '@/utils/formatting';

import { DerivedValue, EditorCard } from '../shared/EditorParts';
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

export function ProtoMechChassisTypeSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: ChassisControls;
}): React.ReactElement {
  return (
    <EditorCard title="Chassis Type">
      <div className="flex flex-wrap gap-4">
        {controls.chassisOptions.map((chassisType) => (
          <label
            key={chassisType}
            className="flex cursor-pointer items-center gap-2"
          >
            <input
              type="radio"
              name="chassisType"
              value={chassisType}
              checked={controls.chassisType === chassisType}
              onChange={() => controls.handleChassisTypeChange(chassisType)}
              disabled={readOnly}
              className="accent-accent"
            />
            <span className="text-text-theme-primary text-sm">
              {CHASSIS_LABELS[chassisType] ?? chassisType}
            </span>
          </label>
        ))}
      </div>
    </EditorCard>
  );
}

export function ProtoMechTonnageField({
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

export function ProtoMechTonnageSection({
  readOnly,
  controls,
}: ReadOnlyProps & {
  controls: TonnageControls;
}): React.ReactElement {
  return (
    <EditorCard title="Tonnage & Weight Class">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ProtoMechTonnageField readOnly={readOnly} controls={controls} />
        <DerivedValue label="Weight Class">{controls.weightClass}</DerivedValue>
      </div>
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
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Input
          variant="compact"
          label="Walk MP"
          type="number"
          value={controls.walkMP}
          onChange={controls.handleWalkMPChange}
          disabled={readOnly}
          min={controls.walkMin}
          max={controls.walkMax}
        />
        <DerivedValue label="Run MP">{controls.runMP}</DerivedValue>
        <Input
          variant="compact"
          label="Jump MP"
          suffix={
            controls.isGliderChassis
              ? '(Glider: 0)'
              : `(max ${controls.jumpMax})`
          }
          type="number"
          value={controls.jumpMP}
          onChange={controls.handleJumpMPChange}
          disabled={readOnly || noJump}
          min={0}
          max={controls.jumpMax}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-sm">
        <span className={cs.text.secondary}>
          Effective Walk:{' '}
          <span className="text-text-theme-primary">
            {controls.effectiveWalk}
          </span>
        </span>
        {controls.hasPartialWing && (
          <span className={cs.text.secondary}>
            Effective Jump:{' '}
            <span className="text-text-theme-primary">
              {controls.effectiveJump}
            </span>
            <span className="ml-1 text-blue-400">
              (+{controls.effectiveJump - controls.jumpMP} Partial Wing)
            </span>
          </span>
        )}
      </div>

      <Checkbox
        className="mt-4"
        label="Myomer Booster"
        checked={controls.hasMyomerBooster}
        onChange={controls.handleMyomerBoosterChange}
        disabled={readOnly || controls.isGliderChassis}
      />
    </EditorCard>
  );
}
