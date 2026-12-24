import React from 'react';

import { Select } from '@/components/ui/Input';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { ManipulatorType } from '@/types/unit/PersonnelInterfaces';

import { EditorCard, FieldGrid } from '../shared/EditorParts';

const MANIPULATOR_OPTIONS = Object.values(ManipulatorType).map((type) => ({
  value: type,
  label: type,
}));

export function BattleArmorManipulatorSection({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const leftManipulator = useBattleArmorStore((s) => s.leftManipulator);
  const rightManipulator = useBattleArmorStore((s) => s.rightManipulator);
  const setLeftManipulator = useBattleArmorStore((s) => s.setLeftManipulator);
  const setRightManipulator = useBattleArmorStore((s) => s.setRightManipulator);
  const sides = [
    ['Left Manipulator', leftManipulator, setLeftManipulator],
    ['Right Manipulator', rightManipulator, setRightManipulator],
  ] as const;
  return (
    <EditorCard title="Manipulators">
      <FieldGrid>
        {sides.map(([label, manipulator, setManipulator]) => (
          <Select
            key={label}
            variant="compact"
            label={label}
            value={manipulator}
            onChange={(e) =>
              !readOnly && setManipulator(e.target.value as ManipulatorType)
            }
            disabled={readOnly}
            options={MANIPULATOR_OPTIONS}
          />
        ))}
      </FieldGrid>
    </EditorCard>
  );
}
