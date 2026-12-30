import React, { useState } from 'react';

import type { IUnitGameState } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import { ChoiceField, NumberField, whole } from '../compactBattle/BattleFields';

/**
 * Armor and structure at one location; nothing for a unit without them. A
 * platoon has only its number of troopers, and a trooper lives or not.
 */
export function DamageEntry({
  unit,
  onChange,
}: {
  readonly unit: IUnitGameState;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement | null {
  const kind = unit.combatState?.kind;
  const held = heldDamageValues(unit);
  const locations = Object.keys(held.armor);
  const at = (location: string) => ({
    location,
    armor: String(held.armor[location] ?? 0),
    structure: String(held.structure[structureLocationOf(location)] ?? 0),
  });
  const [fields, setFields] = useState(() => at(locations[0] ?? ''));
  if (locations.length === 0) return null;
  const edit = (next: typeof fields): void => {
    setFields(next);
    onChange({
      family: 'damage-critical',
      unitId: unit.id,
      armor: { [next.location]: whole(next.armor) },
      structure: {
        [structureLocationOf(next.location)]: whole(next.structure),
      },
    });
  };
  const editStructure = (structure: string): void =>
    edit({ ...fields, structure });

  if (kind === 'platoon')
    return (
      <NumberField
        name="structure"
        label="Troopers"
        min={1}
        value={fields.structure}
        before={at(fields.location).structure}
        onEdit={editStructure}
      />
    );
  return (
    <>
      <ChoiceField
        name="location"
        label={kind === 'squad' ? 'Trooper' : 'Location'}
        value={fields.location}
        options={locations.map((location) => ({
          value: location,
          label: unitLocationDisplayLabel(location),
        }))}
        onEdit={(location) => edit(at(location))}
      />
      <NumberField
        name="armor"
        label="Armor"
        min={0}
        value={fields.armor}
        before={at(fields.location).armor}
        onEdit={(armor) => edit({ ...fields, armor })}
      />
      {kind === 'squad' ? (
        <ChoiceField
          name="structure"
          label="Condition"
          value={fields.structure}
          options={[
            { value: '1', label: 'Alive' },
            { value: '0', label: 'Dead' },
          ]}
          onEdit={(structure) =>
            // A dead trooper has no armor left.
            edit({
              ...fields,
              structure,
              ...(structure === '0' && { armor: '0' }),
            })
          }
        />
      ) : (
        <NumberField
          name="structure"
          label={kind === 'aero' ? 'Structural Integrity' : 'Structure'}
          min={0}
          value={fields.structure}
          before={at(fields.location).structure}
          onEdit={editStructure}
        />
      )}
    </>
  );
}
