import React, { useMemo, useState } from 'react';

import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  attackStays,
  type IGmAttack,
} from '@/utils/gameplay/gmAttackCorrection';
import { hitsOf, resultOfHits } from '@/utils/gameplay/gmAttackResult';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import { ChoiceField, NumberField, whole } from '../compactBattle/BattleFields';
import { BattleAction, BattleRow } from '../compactBattle/BattleWindow';
import {
  attackChoices,
  ruledAttack,
  uncorrectedAttack,
} from './gmAttackChoices';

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

interface IRow {
  readonly location: string;
  readonly damage: string;
}

/** The attack's own hits; one empty row for an attack that took nothing. */
function rowsOf(attack: IGmAttack, locations: readonly string[]): IRow[] {
  const rows = hitsOf(attack).map(({ location, damage }) => ({
    location,
    damage: String(damage),
  }));
  return rows.length > 0
    ? rows
    : [{ location: locations[0] ?? '', damage: '' }];
}

/** Each location the attack hit and what the unit lost there. */
function HitRows({
  kind,
  locations,
  rows,
  onEdit,
}: {
  readonly kind: Kind;
  readonly locations: readonly string[];
  readonly rows: readonly IRow[];
  readonly onEdit: (rows: readonly IRow[]) => void;
}): React.ReactElement {
  const place = kind === 'squad' ? 'Trooper' : 'Location';
  const set = (at: number, change: Partial<IRow>): void =>
    onEdit(
      rows.map((row, index) => (index === at ? { ...row, ...change } : row)),
    );
  const free = locations.filter((location) =>
    rows.every((row) => row.location !== location),
  );
  const [next] = free;
  const several = rows.length > 1;
  const name = (label: string, index: number): string =>
    index > 0 ? `${label} ${index + 1}` : label;
  if (kind === 'platoon')
    return (
      <NumberField
        name="damage"
        label="Troopers Lost"
        min={1}
        value={rows[0]?.damage ?? ''}
        onEdit={(damage) => set(0, { damage })}
      />
    );
  return (
    <>
      {/* Once above the rows; each field has its own name for screen readers. */}
      <div className="-mb-1 flex w-full gap-2 text-sm" aria-hidden="true">
        <span className="flex-1">{place}</span>
        <span className="w-24">Points Lost</span>
        {several && <span className="w-[44px]" />}
      </div>
      <ul className="flex w-full flex-col gap-1" data-testid="gm-attack-hits">
        {rows.map((row, index) => (
          <li key={index} className="flex flex-wrap items-center justify-end">
            <div className="min-w-24 flex-1">
              <ChoiceField
                name="location"
                label={name(place, index)}
                hideLabel
                wide
                value={row.location}
                options={locations
                  .filter(
                    (location) =>
                      location === row.location || free.includes(location),
                  )
                  .map((location) => ({
                    value: location,
                    label: unitLocationDisplayLabel(location),
                  }))}
                onEdit={(location) => set(index, { location })}
              />
            </div>
            <NumberField
              name="damage"
              label={name('Points Lost', index)}
              hideLabel
              min={1}
              value={row.damage}
              onEdit={(damage) => set(index, { damage })}
            />
            {several && (
              <BattleAction
                icon="close"
                label={`Remove ${unitLocationDisplayLabel(row.location)}`}
                onClick={() =>
                  onEdit(rows.filter((_row, other) => other !== index))
                }
              />
            )}
          </li>
        ))}
      </ul>
      {next !== undefined && (
        <BattleRow>
          <span />
          <BattleAction
            icon="add"
            label={kind === 'squad' ? 'Add a Trooper' : 'Add a Location'}
            onClick={() => onEdit([...rows, { location: next, damage: '' }])}
          />
        </BattleRow>
      )}
    </>
  );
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
    readonly rows: readonly IRow[];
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
    rows: rowsOf(attack, locations),
  };
  const rule = ({ hit, rows }: typeof fields) =>
    ruledAttack(session, attack, {
      attackSequence: attack.attackSequence,
      ...(hit
        ? resultOfHits(
            rows.map(({ location, damage }) => ({
              location,
              damage: whole(damage),
            })),
          )
        : { hit }),
    });
  const edit = (change: Partial<typeof fields>): void => {
    const next = { ...fields, ...change };
    setEdited(next);
    onChange(rule(next));
  };
  const placed =
    resultOfHits(
      fields.rows.map(({ location, damage }) => ({
        location,
        damage: Number(damage) || 0,
      })),
    ).damage ?? 0;
  const remaining = (attack.damage ?? 0) - placed;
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
          <HitRows
            kind={kind}
            locations={locations}
            rows={fields.rows}
            onEdit={(rows) => edit({ rows })}
          />
          <BattleRow>
            {attack.damage
              ? remaining >= 0
                ? remaining + ' points left of ' + attack.damage
                : -remaining + ' above the original ' + attack.damage
              : placed + ' points placed'}
          </BattleRow>
        </>
      )}
      {changes.length > 0 && (
        <ul className="w-full px-2" data-testid="gm-attack-changes">
          {changes.map((change) => (
            <li key={change.location}>{changeText(kind, held, change)}</li>
          ))}
        </ul>
      )}
      <details className="w-full">
        <summary>What Stays?</summary>
        <p className="px-2">
          Critical hits, falls, wounds, heat and spent ammunition stay as they
          are, and the battle statistics count the original roll. Attacks of
          earlier turns, artillery and bombs, and attacks on units that left the
          battle cannot be corrected here.
        </p>
      </details>
    </>
  );
}
