/**
 * The host GM's value corrections in a hosted battle: heat, ammunition,
 * damage, an attack, a critical hit, position, initiative, an objective, a
 * rescue. The server applies the order; `getGmCorrectionRefusal` says here
 * beforehand why it would not.
 */
import React, { useMemo, useState } from 'react';

import type {
  IGmCorrectionAppliedPayload,
  IGameSession,
} from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import {
  ChoiceField,
  currentValueCorrection,
  GmValueEntry,
  plannedCorrection,
  useFormInView,
} from '@/components/gameplay/TacticalActionDock';
import { Button, Disclosure } from '@/components/ui';
import { type GmTacticalCommandId } from '@/lib/interventions';
import {
  closedToGmCorrections,
  getGmCorrectionRefusal,
} from '@/utils/gameplay/gmCorrectionRules';
import { UNCHANGED } from '@/utils/gameplay/gmDamageRules';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

const BATTLE_VALUES: readonly GmTacticalCommandId[] = [
  'gm.set-initiative',
  'gm.set-objective',
  'gm.correct-attack',
  'gm.restore-equipment',
];

const CORRECTIONS: ReadonlyArray<{
  readonly value: GmTacticalCommandId;
  readonly label: string;
}> = [
  { value: 'gm.set-damage', label: 'Damage' },
  { value: 'gm.correct-attack', label: 'Attack' },
  { value: 'gm.restore-equipment', label: 'Lost Equipment' },
  { value: 'gm.set-heat-ammo', label: 'Heat or Ammo' },
  { value: 'gm.set-position-facing', label: 'Position and Facing' },
  { value: 'gm.set-lifecycle', label: 'Rescue a Unit' },
  { value: 'gm.set-initiative', label: 'Initiative' },
  { value: 'gm.set-objective', label: 'Objective' },
];

interface INetworkedGmCorrectionProps {
  readonly session: IGameSession;
  /** Names of the units this viewer can see. */
  readonly unitNames: ReadonlyMap<string, { readonly full: string }>;
  /** The battle waits, or this page catches up. Nothing is sent then. */
  readonly paused: boolean;
  readonly onCorrect: (correction: IGmCorrectionAppliedPayload) => void;
}

export function NetworkedGmCorrection(
  props: INetworkedGmCorrectionProps,
): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure
      title="Correct a Value"
      open={open}
      onOpenChange={setOpen}
      className="rounded-lg border border-violet-700/60 bg-violet-950/30"
      data-testid="networked-gm-correction"
    >
      {open && <CorrectionForm {...props} />}
    </Disclosure>
  );
}

function CorrectionForm({
  session,
  unitNames,
  paused,
  onCorrect,
}: INetworkedGmCorrectionProps): React.ReactElement {
  const closed = closedToGmCorrections(session);
  const [commandId, setCommandId] =
    useState<GmTacticalCommandId>('gm.set-damage');
  const [chosenUnit, setChosenUnit] = useState<string | null>(null);
  const [entered, setEntered] = useState<GmCombatInterventionCorrection>();
  const [sent, setSent] = useState(false);
  const form = useFormInView<HTMLDivElement>('correct-a-value');
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );

  const units = Array.from(unitNames, ([value, { full }]) => ({
    value,
    label: full,
  })).filter(({ value }) => session.currentState.units[value]);
  const aboutUnit = !BATTLE_VALUES.includes(commandId);
  const unitId =
    units.find(({ value }) => value === chosenUnit)?.value ??
    units[0]?.value ??
    null;
  const ctx = { selectedUnitId: unitId, activeUnitId: null };
  const correction = entered ?? currentValueCorrection(session, commandId, ctx);
  const {
    payloads: [payload],
    refusal,
  } = plannedCorrection({ commandId, correction }, (value) =>
    getGmCorrectionRefusal(session, grid, value),
  );
  const choose = (change: () => void): void => {
    setEntered(undefined);
    setSent(false);
    change();
  };

  return (
    <div
      ref={form}
      role="group"
      aria-label="Correct a Value"
      tabIndex={-1}
      className="flex scroll-mt-12 flex-col gap-2 outline-none"
    >
      {closed ? (
        <p className="text-text-theme-secondary text-xs">{closed}</p>
      ) : (
        <>
          <div className="text-text-theme-secondary flex flex-wrap gap-2 text-xs">
            <ChoiceField
              name="correction"
              label="Correction"
              value={commandId}
              options={CORRECTIONS}
              onEdit={(value) =>
                choose(() => setCommandId(value as GmTacticalCommandId))
              }
            />
            {aboutUnit && unitId && (
              <ChoiceField
                name="unit"
                label="Unit"
                value={unitId}
                options={units}
                onEdit={(value) => choose(() => setChosenUnit(value))}
              />
            )}
          </div>
          <GmValueEntry
            key={`${commandId}:${unitId}`}
            request={{ commandId, ctx }}
            session={session}
            oneAtATime
            onChange={(value) => {
              setSent(false);
              setEntered(value);
            }}
          />
          <p
            role="status"
            className="text-text-theme-secondary min-h-4 text-xs"
            data-testid="gm-correction-status"
          >
            {paused
              ? 'The battle is paused.'
              : refusal && sent
                ? 'Corrected. Every player sees the new value.'
                : refusal === UNCHANGED && !entered
                  ? 'Change a value to correct it.'
                  : refusal}
          </p>
          <Button
            type="button"
            variant="primary"
            className="self-start"
            disabled={paused || !payload}
            onClick={() => {
              if (!payload) return;
              setSent(true);
              onCorrect(payload);
            }}
            data-testid="gm-correction-apply"
          >
            Correct
          </Button>
        </>
      )}
    </div>
  );
}
