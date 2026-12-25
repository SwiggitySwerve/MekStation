import React, { useState } from 'react';

import type {
  IGameSession,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';
import type { ObjectiveSide } from '@/types/scenario/ScenarioInterfaces';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import { ammoBinLabel } from '@/lib/campaign/repair/partDisplayName';
import { Facing, GameSide } from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  closedToGmCorrections,
  correctableAmmoBins,
  tracksHeat,
} from '@/utils/gameplay/gmCorrectionRules';
import {
  heldDamageValues,
  structureLocationOf,
} from '@/utils/gameplay/gmDamageRules';

import type { IGmTacticalCommandPreviewRequest } from './TacticalActionDock.gmIntervention';

import { FACING_LABELS, FACING_ORDER } from '../FacingPicker.model';
import { turnSideLabel } from '../turnSequence/turnPresentation';
import { AttackEntry } from './TacticalActionDock.gmAttackEntry';
import { EquipmentEntry } from './TacticalActionDock.gmEquipmentEntry';
import { ChoiceField, NumberField, whole } from './TacticalActionDock.gmFields';

type OnChange = (correction: GmCombatInterventionCorrection) => void;

interface GmValueEntryProps {
  /** The command, and the unit it is about. */
  readonly request: Pick<IGmTacticalCommandPreviewRequest, 'commandId'> & {
    readonly ctx: Pick<
      ITacticalCommandContext,
      'selectedUnitId' | 'activeUnitId'
    >;
  };
  readonly session: IGameSession;
  /** Each order carries one value, as in a hosted battle. */
  readonly oneAtATime?: boolean;
  readonly onChange: OnChange;
}

interface UnitEntryProps {
  readonly unit: IUnitGameState;
  readonly onChange: OnChange;
}

interface BattleEntryProps {
  readonly session: IGameSession;
  readonly onChange: OnChange;
}

/** Objectives know two sides only. */
const OBJECTIVE_SIDE_OPTIONS = [GameSide.Player, GameSide.Opponent].map(
  (side) => ({ value: side as string, label: turnSideLabel(side) }),
);

function sideOptions(session: IGameSession) {
  const sides = battleSides(session.currentState.units);
  return sides.map((side) => ({
    value: side as string,
    label: turnSideLabel(side, sides),
  }));
}

/**
 * Heat, and the rounds of one of the bins a correction can reach. A field not
 * edited shows what is so. When only one value can go at a time, an edit
 * forgets the other.
 */
function HeatAmmoEntry({
  session,
  unit,
  oneAtATime,
  onChange,
}: UnitEntryProps &
  BattleEntryProps &
  Pick<GmValueEntryProps, 'oneAtATime'>): React.ReactElement | null {
  const bins = correctableAmmoBins(session, unit.id);
  const [fields, setFields] = useState<{
    readonly heat?: string;
    readonly binId?: string;
    readonly rounds?: string;
  }>({});
  const binOf = (binId?: string) =>
    bins.find((entry) => entry.binId === binId) ?? bins[0];
  const bin = binOf(fields.binId);
  const roundsLeft = (binId?: string) =>
    String(binOf(binId)?.remainingRounds ?? '');
  const edit = (change: typeof fields): void => {
    const next = oneAtATime
      ? { binId: fields.binId, ...change }
      : { ...fields, ...change };
    setFields(next);
    const { heat, rounds } = next;
    const held = binOf(next.binId);
    onChange({
      family: 'heat-ammo',
      unitId: unit.id,
      ...(heat !== undefined && { heat: whole(heat) }),
      ...(held &&
        rounds !== undefined && {
          ammoState: {
            [held.binId]: { ...held, remainingRounds: whole(rounds) },
          },
        }),
    });
  };
  // Two bins can share a name; the later ones are numbered.
  const names = bins.map(ammoBinLabel);
  const options = bins.map(({ binId, remainingRounds, maxRounds }, index) => {
    const same = names.slice(0, index).filter((n) => n === names[index]).length;
    const name = same ? `${names[index]} (${same + 1})` : names[index];
    return {
      value: binId,
      label: `${name}, ${remainingRounds} of ${maxRounds} rounds`,
    };
  });
  const heated = tracksHeat(unit);
  if (!heated && bins.length === 0) return null;

  return (
    <>
      {heated && (
        <NumberField
          name="heat"
          label="Heat"
          min={0}
          value={fields.heat ?? String(unit.heat)}
          onEdit={(heat) => edit({ heat })}
        />
      )}
      {bins.length > 0 && (
        <>
          <ChoiceField
            name="bin"
            label="Ammo Bin"
            value={bin?.binId ?? ''}
            options={options}
            onEdit={(binId) => edit({ binId, rounds: roundsLeft(binId) })}
          />
          <NumberField
            name="rounds"
            label="Rounds"
            min={0}
            max={bin?.maxRounds}
            value={fields.rounds ?? roundsLeft(fields.binId)}
            onEdit={(rounds) => edit({ rounds })}
          />
        </>
      )}
    </>
  );
}

function PositionEntry({ unit, onChange }: UnitEntryProps): React.ReactElement {
  const [fields, setFields] = useState(() => ({
    q: String(unit.position.q),
    r: String(unit.position.r),
    facing: unit.facing,
  }));
  const edit = (change: Partial<typeof fields>): void => {
    const next = { ...fields, ...change };
    setFields(next);
    // A unit whose facing is unchanged keeps the way its torso is turned.
    const secondaryFacing =
      next.facing === unit.facing
        ? (unit.secondaryFacing ?? unit.facing)
        : next.facing;
    onChange({
      family: 'reposition-facing',
      unitId: unit.id,
      position: { q: whole(next.q), r: whole(next.r) },
      facing: next.facing,
      secondaryFacing,
    });
  };

  return (
    <>
      <NumberField
        name="q"
        label="Hex q"
        value={fields.q}
        onEdit={(q) => edit({ q })}
      />
      <NumberField
        name="r"
        label="Hex r"
        value={fields.r}
        onEdit={(r) => edit({ r })}
      />
      <ChoiceField
        name="facing"
        label="Facing"
        value={String(fields.facing)}
        options={FACING_ORDER.map((facing) => ({
          value: String(facing),
          label: FACING_LABELS[facing],
        }))}
        onEdit={(value) => edit({ facing: Number(value) as Facing })}
      />
    </>
  );
}

/** Armor and structure at one location; nothing for a unit without them. */
function DamageEntry({
  unit,
  onChange,
}: UnitEntryProps): React.ReactElement | null {
  const held = heldDamageValues(unit);
  const locations = Object.keys(held?.armor ?? {});
  const at = (location: string) => ({
    location,
    armor: String(held?.armor[location] ?? 0),
    structure: String(held?.structure[structureLocationOf(location)] ?? 0),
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

  return (
    <>
      <ChoiceField
        name="location"
        label="Location"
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
        onEdit={(armor) => edit({ ...fields, armor })}
      />
      <NumberField
        name="structure"
        label="Structure"
        min={0}
        value={fields.structure}
        onEdit={(structure) => edit({ ...fields, structure })}
      />
    </>
  );
}

function InitiativeEntry({
  session,
  onChange,
}: BattleEntryProps): React.ReactElement {
  const state = session.currentState;
  const [fields, setFields] = useState(() => {
    const winner = state.initiativeWinner ?? GameSide.Player;
    return { winner, firstMover: state.firstMover ?? winner };
  });
  const edit = (next: typeof fields): void => {
    setFields(next);
    onChange({
      family: 'turn-order',
      initiativeWinner: next.winner,
      firstMover: next.firstMover,
    });
  };

  return (
    <>
      <ChoiceField
        name="winner"
        label="Initiative Winner"
        value={fields.winner}
        options={sideOptions(session)}
        onEdit={(value) => edit({ ...fields, winner: value as GameSide })}
      />
      <ChoiceField
        name="first-mover"
        label="Moves First"
        value={fields.firstMover}
        options={sideOptions(session)}
        onEdit={(value) => edit({ ...fields, firstMover: value as GameSide })}
      />
    </>
  );
}

/** Controller and turns held of one marker; nothing without objectives. */
function ObjectiveEntry({
  session,
  onChange,
}: BattleEntryProps): React.ReactElement {
  const markers = Object.values(session.currentState.objectives ?? {});
  const at = (objectiveId: string) => {
    const marker = markers.find((entry) => entry.id === objectiveId);
    return {
      objectiveId,
      controlSide: marker?.controlSide ?? 'neutral',
      held: String(marker?.holdProgress ?? 0),
      most: Math.max(0, (marker?.holdTurnsRequired ?? 1) - 1),
    };
  };
  const [fields, setFields] = useState(() => at(markers[0]?.id ?? ''));
  const edit = (next: typeof fields): void => {
    setFields(next);
    onChange({
      family: 'objective-state',
      objectiveId: next.objectiveId,
      patch: {
        controlSide: next.controlSide,
        holdProgress: whole(next.held),
      },
    });
  };

  return (
    <>
      <ChoiceField
        name="objective"
        label="Objective"
        value={fields.objectiveId}
        options={markers.map(({ id, objectiveType, hexKey }) => ({
          value: id,
          label: `${objectiveType.charAt(0).toUpperCase()}${objectiveType.slice(1)}, hex ${hexKey}`,
        }))}
        onEdit={(objectiveId) => edit(at(objectiveId))}
      />
      <ChoiceField
        name="controller"
        label="Controller"
        value={fields.controlSide}
        options={[
          ...OBJECTIVE_SIDE_OPTIONS,
          { value: 'neutral', label: 'Nobody' },
        ]}
        onEdit={(value) =>
          edit({ ...fields, controlSide: value as ObjectiveSide })
        }
      />
      <NumberField
        name="held"
        label="Turns Held"
        min={0}
        max={fields.most}
        value={fields.held}
        onEdit={(held) => edit({ ...fields, held })}
      />
    </>
  );
}

/** The fields one command shows, or null when it has none to show. */
function entryFor({
  request: { commandId, ctx },
  session,
  oneAtATime,
  onChange,
}: GmValueEntryProps): React.ReactElement | null {
  if (closedToGmCorrections(session)) return null;
  const unitId = ctx.selectedUnitId ?? ctx.activeUnitId;
  const unit = unitId ? session.currentState.units[unitId] : undefined;
  if (commandId === 'gm.set-initiative')
    return <InitiativeEntry session={session} onChange={onChange} />;
  if (commandId === 'gm.correct-attack')
    return <AttackEntry session={session} onChange={onChange} />;
  if (commandId === 'gm.restore-equipment')
    return <EquipmentEntry session={session} onChange={onChange} />;
  if (commandId === 'gm.set-objective')
    return Object.keys(session.currentState.objectives ?? {}).length > 0 ? (
      <ObjectiveEntry session={session} onChange={onChange} />
    ) : null;
  if (!unit) return null;
  switch (commandId) {
    case 'gm.set-heat-ammo':
      return (
        <HeatAmmoEntry
          session={session}
          unit={unit}
          oneAtATime={oneAtATime}
          onChange={onChange}
        />
      );
    case 'gm.set-position-facing':
      return <PositionEntry unit={unit} onChange={onChange} />;
    case 'gm.set-damage':
      return <DamageEntry unit={unit} onChange={onChange} />;
    case 'gm.set-lifecycle':
      return <p>The unit leaves the battle alive and counts as recovered.</p>;
    default:
      return null;
  }
}

/**
 * The fields of a GM correction, filled with the present values. Each edit
 * asks for a new preview. Commands without a value draw nothing, and so does a
 * battle that takes no corrections.
 */
export function GmValueEntry(
  props: GmValueEntryProps,
): React.ReactElement | null {
  const entry = entryFor(props);
  return (
    entry && (
      <div
        className="text-text-theme-secondary flex flex-wrap gap-2 text-xs"
        data-testid="gm-value-entry"
      >
        {entry}
      </div>
    )
  );
}
