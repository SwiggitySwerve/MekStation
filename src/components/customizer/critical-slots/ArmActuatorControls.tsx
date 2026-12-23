import React from 'react';

import { Button } from '@/components/ui/Button';
import { useUnitStore } from '@/stores/useUnitStore';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import {
  changeArmActuator,
  type ArmActuatorPart,
  type ArmLocation,
} from '@/utils/construction/armActuators';

const PARTS: readonly { part: ArmActuatorPart; label: string }[] = [
  { part: 'hand', label: 'Hand' },
  { part: 'lowerArm', label: 'Lower Arm' },
];

/**
 * One Remove or Restore button per actuator of an arm, with any refusal.
 * Only biped and tripod 'Mechs can leave actuators out.
 */
export function ArmActuatorControls({
  location,
  readOnly,
}: {
  readonly location: ArmLocation;
  readonly readOnly: boolean;
}): React.ReactElement | null {
  const configuration =
    useUnitStore((s) => s.configuration) ?? MechConfiguration.BIPED;
  const armActuators = useUnitStore((s) => s.armActuators);
  const equipment = useUnitStore((s) => s.equipment);
  const isOmni = useUnitStore((s) => s.isOmni);
  const setArmActuator = useUnitStore((s) => s.setArmActuator);

  const controls = PARTS.map(({ part, label }) => {
    const installed = armActuators?.[location]?.[part] ?? true;
    const change = changeArmActuator(
      { armActuators, equipment, isOmni },
      location,
      part,
      !installed,
    );
    return {
      part,
      installed,
      text: `${installed ? 'Remove' : 'Restore'} ${label}`,
      refusal: 'refusal' in change ? change.refusal : undefined,
    };
  });

  if (
    configuration !== MechConfiguration.BIPED &&
    configuration !== MechConfiguration.TRIPOD
  )
    return null;

  return (
    <div className="border-border-theme flex flex-wrap gap-1 border-t p-1">
      {controls.map(({ part, installed, text, refusal }) => (
        <Button
          key={part}
          size="sm"
          variant="secondary"
          className="min-h-11 flex-1 lg:pointer-fine:min-h-[30px]"
          disabled={readOnly || refusal !== undefined}
          onClick={() => setArmActuator(location, part, !installed)}
        >
          {text}
        </Button>
      ))}
      {controls.map(
        ({ part, refusal }) =>
          refusal && (
            <p key={part} className="w-full text-xs text-amber-400">
              {refusal}
            </p>
          ),
      )}
    </div>
  );
}
