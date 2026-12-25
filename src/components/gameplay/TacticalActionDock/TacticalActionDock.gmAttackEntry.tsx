import React, { useMemo, useState } from 'react';

import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import { Disclosure } from '@/components/ui';
import { attackStays } from '@/utils/gameplay/gmAttackCorrection';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import {
  attackChoices,
  ruledAttack,
  uncorrectedAttack,
} from './gmAttackChoices';
import { ChoiceField, NumberField, whole } from './TacticalActionDock.gmFields';

type Kind = NonNullable<IUnitGameState['combatState']>['kind'] | undefined;

/** "Left Arm: armor 5 → 10", "Trooper 2: alive → dead", "Troopers 28 → 21". */
function changeText(
  kind: Kind,
  held: ReturnType<typeof heldDamageValues>,
  {
    location,
    armor,
    structure,
  }: { location: string; armor: number; structure: number },
): string {
  const inside = held.structure[structureLocationOf(location)];
  if (kind === 'platoon') return `Troopers ${inside} → ${structure}`;
  const parts: string[] = [];
  if (held.armor[location] !== armor)
    parts.push(`armor ${held.armor[location]} → ${armor}`);
  if (inside !== structure)
    parts.push(
      kind === 'squad'
        ? structure > 0
          ? 'dead → alive'
          : 'alive → dead'
        : `structure ${inside} → ${structure}`,
    );
  return `${unitLocationDisplayLabel(location)}: ${parts.join(', ')}`;
}

const RESULTS = [
  { value: 'hit', label: 'Hit' },
  { value: 'miss', label: 'Miss' },
];

/**
 * One attack of this turn and what it should have done: whether it hit, where
 * and what the unit lost by it. Lists the values that would change. An attack
 * that cannot be corrected has no fields; the battle says why.
 */
export function AttackEntry({
  session,
  onChange,
}: {
  readonly session: IGameSession;
  readonly onChange: (correction: GmCombatInterventionCorrection) => void;
}): React.ReactElement | null {
  const choices = useMemo(() => attackChoices(session), [session]);
  const [chosen, setChosen] = useState(choices[0]?.value);
  const [edited, setEdited] = useState<{
    readonly hit: boolean;
    readonly location: string;
    readonly damage: string;
  }>();
  const choice = choices.find(({ value }) => value === chosen) ?? choices[0];
  const stays = useMemo(
    () => choice && attackStays(session, choice.attack),
    [session, choice],
  );
  const target = choice && session.currentState.units[choice.attack.targetId];
  const held = target && heldDamageValues(target);
  if (!held) return null;

  const { attack } = choice;
  const kind = target.combatState?.kind;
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
      {!stays && (
        <ChoiceField
          name="result"
          label="Result"
          value={fields.hit ? 'hit' : 'miss'}
          options={RESULTS}
          onEdit={(value) => edit({ hit: value === 'hit' })}
        />
      )}
      {!stays && fields.hit && (
        <>
          {kind !== 'platoon' && (
            <ChoiceField
              name="location"
              label={kind === 'squad' ? 'Trooper' : 'Location'}
              value={fields.location}
              options={locations.map((location) => ({
                value: location,
                label: unitLocationDisplayLabel(location),
              }))}
              onEdit={(location) => edit({ location })}
            />
          )}
          <NumberField
            name="damage"
            label={kind === 'platoon' ? 'Troopers Lost' : 'Points Lost'}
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
          {changes.map((change) => (
            <li key={change.location}>{changeText(kind, held, change)}</li>
          ))}
        </ul>
      )}
      {!stays && attack.groups && (
        <p className="w-full">
          This attack hit several locations. A corrected hit puts all of it in
          one.
        </p>
      )}
      <Disclosure
        title="What Stays?"
        className="border-border-theme-subtle w-full rounded border"
      >
        Critical hits, falls, wounds, heat and spent ammunition stay as they
        are, and the battle statistics count the original roll. Attacks of
        earlier turns, artillery and bombs, and attacks on units that left the
        battle cannot be corrected here.
      </Disclosure>
    </>
  );
}
