import React, { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { Disclosure } from '@/components/ui';

import { equipmentChoices, noHitChosen, takenBack } from './gmEquipmentChoices';
import { ChoiceField } from './TacticalActionDock.gmFields';

/** One critical hit to take back. The preview says why another one stays. */
export function EquipmentEntry({
  session,
  onChange,
}: {
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement | null {
  const units = useMemo(() => equipmentChoices(session), [session]);
  const [chosen, setChosen] = useState({ unit: '', hit: '' });
  const unit = units.find(({ value }) => value === chosen.unit) ?? units[0];
  if (!unit) return null;
  const hit = unit.hits.find(({ value }) => value === chosen.hit);

  return (
    <>
      <ChoiceField
        name="hit-unit"
        label="Unit"
        value={unit.value}
        options={units.map(({ value, label }) => ({ value, label }))}
        onEdit={(value) => {
          setChosen({ unit: value, hit: '' });
          onChange(noHitChosen(value));
        }}
      />
      <div className="w-full">
        <ChoiceField
          name="equipment"
          label="Critical Hit"
          wide
          value={hit?.value ?? ''}
          options={[
            ...(hit ? [] : [{ value: '', label: 'Choose Critical Hit' }]),
            ...unit.hits.map(({ value, label }) => ({ value, label })),
          ]}
          onEdit={(value) => {
            setChosen({ unit: unit.value, hit: value });
            onChange(takenBack(session, unit.value, Number(value)));
          }}
        />
      </div>
      {!hit?.stays && <p className="w-full">What it destroyed works again.</p>}
      <Disclosure
        title="What Stays?"
        className="border-border-theme-subtle w-full rounded border"
      >
        A hit stays when a fall, a shutdown, an explosion or a wound has
        followed from it. A piece that two hits destroyed needs both taken back.
        Heat stays as it is, and the battle statistics count the original hit. A
        piloting roll that still waits because of the hit is dropped.
      </Disclosure>
    </>
  );
}
