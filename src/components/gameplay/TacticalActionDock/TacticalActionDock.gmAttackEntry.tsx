import React, { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import {
  attackChoices,
  NO_ATTACK,
  ruledAttack,
  uncorrectedAttack,
} from './gmAttackChoices';
import { ChoiceField, NumberField, whole } from './TacticalActionDock.gmFields';

const RESULTS = [
  { value: 'hit', label: 'Hit' },
  { value: 'miss', label: 'Miss' },
];

/**
 * One attack of this turn and what it should have done: whether it hit, where
 * and for how much. Lists the armor and structure that would change.
 */
export function AttackEntry({
  session,
  onChange,
}: {
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement {
  const choices = useMemo(() => attackChoices(session), [session]);
  const [chosen, setChosen] = useState(choices[0]?.value);
  const [edited, setEdited] = useState<{
    readonly hit: boolean;
    readonly location: string;
    readonly damage: string;
  }>();
  const choice = choices.find(({ value }) => value === chosen) ?? choices[0];
  const target = choice && session.currentState.units[choice.attack.targetId];
  const held = target && heldDamageValues(target);
  if (!choice || !held) return <p>{NO_ATTACK}</p>;

  const { attack } = choice;
  const locations = Object.keys(held.armor);
  const fields = edited ?? {
    hit: attack.hit,
    location:
      attack.location && locations.includes(attack.location)
        ? attack.location
        : (locations[0] ?? ''),
    damage: String(attack.damage ?? ''),
  };
  const rule = ({ hit, location, damage }: typeof fields) =>
    ruledAttack(session, attack, {
      attackSequence: attack.attackSequence,
      hit,
      ...(hit && { location, damage: whole(damage) }),
    });
  const edit = (change: Partial<typeof fields>): void => {
    const next = { ...fields, ...change };
    setEdited(next);
    onChange(rule(next));
  };
  const changes = edited ? rule(edited).changes : [];

  return (
    <>
      <div className="w-full">
        <ChoiceField
          name="attack"
          label="Attack"
          wide
          value={choice.value}
          options={choices.map(({ value, label }) => ({ value, label }))}
          onEdit={(value) => {
            setChosen(value);
            setEdited(undefined);
            const next = choices.find((entry) => entry.value === value);
            if (next) onChange(uncorrectedAttack(next.attack));
          }}
        />
      </div>
      <ChoiceField
        name="result"
        label="Result"
        value={fields.hit ? 'hit' : 'miss'}
        options={RESULTS}
        onEdit={(value) => edit({ hit: value === 'hit' })}
      />
      {fields.hit && (
        <>
          <ChoiceField
            name="location"
            label="Location"
            value={fields.location}
            options={locations.map((location) => ({
              value: location,
              label: unitLocationDisplayLabel(location),
            }))}
            onEdit={(location) => edit({ location })}
          />
          <NumberField
            name="damage"
            label="Damage"
            min={1}
            value={fields.damage}
            onEdit={(damage) => edit({ damage })}
          />
        </>
      )}
      {changes.length > 0 && (
        <ul
          className="text-text-theme-primary w-full"
          data-testid="gm-attack-changes"
        >
          {changes.map(({ location, armor, structure }) => (
            <li key={location}>
              {`${unitLocationDisplayLabel(location)}: ${[
                ['armor', held.armor[location], armor],
                [
                  'structure',
                  held.structure[structureLocationOf(location)],
                  structure,
                ],
              ]
                .filter(([, now, then]) => now !== then)
                .map(([name, now, then]) => `${name} ${now} → ${then}`)
                .join(', ')}`}
            </li>
          ))}
        </ul>
      )}
      <p className="w-full">
        {attack.spread
          ? 'This attack hit several locations. A corrected hit puts all of its damage in one. '
          : ''}
        Critical hits, falls, wounds, heat and spent ammunition stay as they
        are. The battle statistics count the original roll.
      </p>
    </>
  );
}
