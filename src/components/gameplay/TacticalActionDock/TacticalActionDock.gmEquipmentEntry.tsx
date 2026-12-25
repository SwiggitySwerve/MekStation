import React, { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { equipmentChoices, takenBack } from './gmEquipmentChoices';
import { ChoiceField } from './TacticalActionDock.gmFields';

/** One critical hit to take back. The preview says why another one stays. */
export function EquipmentEntry({
  session,
  onChange,
}: {
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement | null {
  const choices = useMemo(() => equipmentChoices(session), [session]);
  const [chosen, setChosen] = useState('');
  if (choices.length === 0) return null;
  const held = choices.some(({ value }) => value === chosen) ? chosen : '';

  return (
    <>
      <div className="w-full">
        <ChoiceField
          name="equipment"
          label="Critical Hit"
          wide
          value={held}
          options={[
            ...(held ? [] : [{ value: '', label: 'Choose Critical Hit' }]),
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
        What the hit destroyed works again, and a piloting roll it still asks
        for is not made. A piece that two hits destroyed needs both taken back.
        A hit stays when a fall, a shutdown, an explosion or a wound has
        followed from it. Heat stays as it is, and the battle statistics count
        the original hit.
      </p>
    </>
  );
}
