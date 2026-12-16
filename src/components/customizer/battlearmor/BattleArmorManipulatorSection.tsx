/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { ManipulatorType } from '@/types/unit/PersonnelInterfaces';

import { customizerStyles as cs } from '../styles';

const MANIPULATOR_OPTIONS = Object.values(ManipulatorType);

export function BattleArmorManipulatorSection({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const leftManipulator = useBattleArmorStore((s) => s.leftManipulator);
  const rightManipulator = useBattleArmorStore((s) => s.rightManipulator);
  const setLeftManipulator = useBattleArmorStore((s) => s.setLeftManipulator);
  const setRightManipulator = useBattleArmorStore((s) => s.setRightManipulator);
  const leftId = React.useId(),
    rightId = React.useId();
  return (
    <div className={cs.panel.main}>
      <h3 className={cs.text.sectionTitle}>Manipulators</h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor={leftId} className={cs.text.label}>
            Left Manipulator
          </label>
          <select
            id={leftId}
            value={leftManipulator}
            onChange={(e) =>
              !readOnly && setLeftManipulator(e.target.value as ManipulatorType)
            }
            disabled={readOnly}
            className={cs.select.full}
          >
            {MANIPULATOR_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={rightId} className={cs.text.label}>
            Right Manipulator
          </label>
          <select
            id={rightId}
            value={rightManipulator}
            onChange={(e) =>
              !readOnly &&
              setRightManipulator(e.target.value as ManipulatorType)
            }
            disabled={readOnly}
            className={cs.select.full}
          >
            {MANIPULATOR_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
