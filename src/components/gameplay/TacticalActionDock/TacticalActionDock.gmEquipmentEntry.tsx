import React, { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import {
  equipmentChoices,
  NO_EQUIPMENT,
  takenBack,
} from './gmEquipmentChoices';
import { ChoiceField } from './TacticalActionDock.gmFields';

/** One critical hit to take back, out of those that can be. */
export function EquipmentEntry({
  session,
  onChange,
}: {
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement {
  const choices = useMemo(() => equipmentChoices(session), [session]);
  const [chosen, setChosen] = useState('');
  if (choices.length === 0) return <p>{NO_EQUIPMENT}</p>;
  const held = choices.some(({ value }) => value === chosen) ? chosen : '';

  return (
    <>
      <div className="w-full">
        <ChoiceField
          name="equipment"
          label="Equipment"
          wide
          value={held}
          options={[
            ...(held ? [] : [{ value: '', label: 'Choose Equipment' }]),
            ...choices.map(({ value, label }) => ({ value, label })),
          ]}
          onEdit={(value) => {
            setChosen(value);
            const hit = choices.find((entry) => entry.value === value);
            if (hit) onChange(takenBack(session, hit.unitId, hit.hitSequence));
          }}
        />
      </div>
      <p className="w-full">
        The critical hit is taken back, so what it destroyed works again. A
        piece that two hits destroyed needs both taken back. Heat, falls and
        wounds stay as they are, and the battle statistics count the original
        hit.
      </p>
    </>
  );
}
