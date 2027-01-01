import React, { useState } from 'react';

import type {
  IGameSession,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';
import type { ObjectiveSide } from '@/types/scenario/ScenarioInterfaces';

import {
  ammoBinLabel,
  ammoBinPlace,
} from '@/lib/campaign/repair/partDisplayName';
import { Facing, GameSide } from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  closedToGmCorrections,
  correctableAmmoBins,
  tracksHeat,
} from '@/utils/gameplay/gmCorrectionRules';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IGmTacticalCommandPreviewRequest } from './TacticalActionDock.gmIntervention';

import { ChoiceField, NumberField, whole } from '../compactBattle/BattleFields';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleRow } from '../compactBattle/BattleWindow';
import { FACING_LABELS, FACING_ORDER } from '../FacingPicker.model';
import {
  useBoardDirections,
  useNamedBoard,
} from '../HexMapDisplay/BoardDirections';
import { facingDegrees, shownFacing } from '../HexMapDisplay/projection';
import { recordSheetWeaponLocationLabels } from '../recordSheetLiveFacts';
import { turnSideLabel } from '../turnSequence/turnPresentation';
import { numbered } from './gmAttackChoices';
import { AttackEntry } from './TacticalActionDock.gmAttackEntry';
import { DamageEntry } from './TacticalActionDock.gmDamageEntry';
import { EquipmentEntry } from './TacticalActionDock.gmEquipmentEntry';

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
 * edited shows what is so.
 */
function HeatAmmoEntry({
  session,
  unit,
  onChange,
}: UnitEntryProps & BattleEntryProps): React.ReactElement | null {
  const bins = correctableAmmoBins(session, unit.id);
  const [binPicker, setBinPicker] = useState<HTMLDivElement | null>(null);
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
    const next = { ...fields, ...change };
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
  const number = numbered();
  const options = bins.map((bin) => {
    // The bin supplies its storage slot. On a quad the sheet names that
    // slot for the front or rear leg in both the picker and its trigger.
    const location = ammoBinPlace(bin.binId) ?? bin.location;
    const { full, short } = recordSheetWeaponLocationLabels(
      location,
      unit.isQuad,
    );
    const slot = unit.isQuad
      ? recordSheetWeaponLocationLabels(location).full
      : full;
    const title = ammoBinLabel(bin)
      .replace(/ Ammo(?=,|$)/, '')
      .replace(', ', ' · ');
    const label = number(title.replace(' · ' + slot, ' · ' + full), '');
    return {
      value: bin.binId,
      label,
      shortLabel: label.replace(' · ' + full, ' · ' + short),
    };
  });
  const heated = tracksHeat(unit);
  if (!heated && bins.length === 0) return null;

  return (
    <>
      {bins.length > 0 && (
        <ChoiceField
          name="bin"
          label="Ammo Bin"
          triggerLabel="Rounds"
          triggerHost={binPicker}
          value={bin?.binId ?? ''}
          options={options}
          onEdit={(binId) => edit({ binId, rounds: roundsLeft(binId) })}
        />
      )}
      {heated && (
        <NumberField
          name="heat"
          label="Heat"
          min={0}
          before={String(unit.heat)}
          value={fields.heat ?? String(unit.heat)}
          onEdit={(heat) => edit({ heat })}
        />
      )}
      {bins.length > 0 && (
        <NumberField
          name="rounds"
          label="Rounds"
          labelHost={setBinPicker}
          min={0}
          max={bin?.maxRounds}
          before={roundsLeft(fields.binId)}
          value={fields.rounds ?? roundsLeft(fields.binId)}
          onEdit={(rounds) => edit({ rounds })}
        />
      )}
    </>
  );
}

function readHex(text: string) {
  const parts = text.split(',');
  return {
    q: whole(parts[0]),
    r: parts.length === 2 ? whole(parts[1]) : Number.NaN,
  };
}

function PositionEntry({ unit, onChange }: UnitEntryProps): React.ReactElement {
  const surface = useBattleSurface();
  const view = useBoardDirections();
  const board = useNamedBoard();
  const currentHex = React.useId();
  const [fields, setFields] = useState(() => ({
    hex: '',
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
      position: next.hex ? readHex(next.hex) : unit.position,
      facing: next.facing,
      secondaryFacing,
    });
  };

  const mark = surface?.markCorrectionHex;
  const picker = surface?.correctHex;
  const visible = surface?.panel === 'orders' || surface?.panel === 'details';
  React.useLayoutEffect(() => {
    if (!mark || !visible) return;
    const hex = fields.hex ? readHex(fields.hex) : unit.position;
    mark(Number.isInteger(hex.q) && Number.isInteger(hex.r) ? hex : null);
    return () => mark(null);
  }, [mark, visible, fields.hex, unit.position]);
  React.useLayoutEffect(() => {
    if (!picker || !visible) return;
    picker.current = (hex) => edit({ hex: coordToKey(hex) });
    return () => {
      picker.current = null;
    };
  });
  return (
    <>
      <BattleRow>
        <span>Tap a hex</span>
        <span id={currentHex} hidden>
          Current hex {coordToKey(unit.position)}
        </span>
        <input
          className="min-h-11 w-24 bg-transparent text-right"
          aria-label="Hex"
          aria-describedby={currentHex}
          value={fields.hex}
          autoComplete="off"
          onChange={(event) => edit({ hex: event.target.value })}
        />
      </BattleRow>
      <ChoiceField
        name="facing"
        label="Facing"
        value={String(fields.facing)}
        options={FACING_ORDER.map((facing) => ({
          value: String(facing),
          label: FACING_LABELS[shownFacing(facing, board)],
          turn: facingDegrees(view, facing),
        }))}
        onEdit={(value) => edit({ facing: Number(value) as Facing })}
      />
    </>
  );
}

function InitiativeEntry({
  session,
  onChange,
}: BattleEntryProps): React.ReactElement {
  const state = session.currentState;
  const winner = state.initiativeWinner ?? GameSide.Player;
  const current = { winner, firstMover: state.firstMover ?? winner };
  const [draft, setDraft] = useState<typeof current>();
  const fields = draft ?? current;
  const edit = (next: typeof fields): void => {
    setDraft(next);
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
        editOnReselect={!draft && pendingInitiativeWinner(session) !== null}
        value={fields.firstMover}
        options={sideOptions(session)}
        onEdit={(value) => edit({ ...fields, firstMover: value as GameSide })}
      />
    </>
  );
}

/** Controller and rounds held of one marker; nothing without objectives. */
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
        label="Rounds Held"
        min={0}
        max={fields.most}
        before={at(fields.objectiveId).held}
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
        <HeatAmmoEntry session={session} unit={unit} onChange={onChange} />
      );
    case 'gm.set-position-facing':
      return <PositionEntry unit={unit} onChange={onChange} />;
    case 'gm.set-damage':
      return <DamageEntry unit={unit} onChange={onChange} />;
    case 'gm.set-lifecycle':
      return <BattleRow>Leaves alive · recovered</BattleRow>;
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
      <div className="w-full text-sm" data-testid="gm-value-entry">
        {entry}
      </div>
    )
  );
}
