/**
 * The host GM's value corrections in a hosted battle: heat, ammunition,
 * damage, an attack, a critical hit, position, initiative, an objective, a
 * rescue. The server applies the order; `getGmCorrectionRefusal` says here
 * beforehand why it would not.
 */
import React, { useMemo, useState } from 'react';

import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import {
  ChoiceField,
  currentValueCorrection,
  GmValueEntry,
  plannedCorrection,
  useFormInView,
} from '@/components/gameplay/TacticalActionDock';
import { AppIcon } from '@/components/ui/AppIcon';
import { matchesCanonicalImage } from '@/lib/events/replay/eventValues';
import { type GmTacticalCommandId } from '@/lib/interventions';
import {
  GameEventType,
  type IGmCorrectionAppliedPayload,
} from '@/types/gameplay';
import { lastSideStanding } from '@/utils/gameplay/battleSides';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import { applyEvent } from '@/utils/gameplay/gameState/eventDispatch';
import {
  closedToGmCorrections,
  getGmCorrectionRefusal,
} from '@/utils/gameplay/gmCorrectionRules';
import { UNCHANGED } from '@/utils/gameplay/gmDamageRules';
import { NOT_UNDONE } from '@/utils/gameplay/gmEquipmentCorrection';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { roundWording } from '../gameplay/battleLog/roundLabel';
import { useBattleSurface } from '../gameplay/compactBattle/BattleSurface';
import {
  BattleSection,
  BattleAction,
  BattleRow,
} from '../gameplay/compactBattle/BattleWindow';
import { GM_COMMAND_DISPLAY } from '../gameplay/TacticalActionDock/commands/gmReferralCommands';
import {
  correctionReason,
  GmCorrectionEditor,
} from '../gameplay/TacticalActionDock/GmCorrectionEditor';
import { GmFactsHost } from '../gameplay/TacticalActionDock/GmWhatStays';
import styles from './NetworkedGameSurface.module.css';
import { SideMark } from './SideMark';

const CORRECTIONS: ReadonlyArray<{
  readonly value: GmTacticalCommandId;
  readonly label: string;
}> = [
  { value: 'gm.set-damage', label: 'Damage' },
  { value: 'gm.correct-attack', label: 'Attack' },
  { value: 'gm.restore-equipment', label: 'Critical Hit' },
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
  /** The players do not see everything; this host does. */
  readonly hidden?: boolean;
  /** This host has Rewind Battle. */
  readonly canRewind: boolean;
  readonly onCorrect: (
    corrections: readonly IGmCorrectionAppliedPayload[],
  ) => void;
}

interface ISentOrder {
  readonly payloads: readonly IGmCorrectionAppliedPayload[];
  /** The last event of the battle when the order left this page. */
  readonly after: number;
}

/** The server recorded every value of the order. Leaving the page is no answer. */
function isRecorded(
  { events }: IGameSession,
  { payloads, after }: ISentOrder,
): boolean {
  const recorded = events.flatMap(({ type, sequence, payload }) => {
    if (type !== GameEventType.GmCorrectionApplied || sequence <= after)
      return [];
    // The server marks an order's first event with the order's id.
    const { intentId: _order, ...value } = payload as { intentId?: string };
    return [value];
  });
  return payloads.every((sent) => {
    // As it goes over the wire, without fields that hold nothing.
    const image: unknown = JSON.parse(JSON.stringify(sent));
    return recorded.some((value) => matchesCanonicalImage(value, image));
  });
}

/** Whether the battle is over once these values are set. */
function endsBattle(
  session: IGameSession,
  payloads: readonly IGmCorrectionAppliedPayload[],
): boolean {
  const after = payloads.reduce(
    (state, payload) =>
      applyEvent(state, createGmCorrectionAppliedEvent(session, payload)),
    session.currentState,
  );
  return lastSideStanding(after) !== null;
}

export function NetworkedGmCorrection(
  props: INetworkedGmCorrectionProps,
): React.ReactElement {
  const [open, setOpen] = useState(false);
  const restore = React.useRef(false);
  return (
    <BattleSection data-testid="networked-gm-correction">
      {open ? (
        <CorrectionForm
          {...props}
          onBack={() => {
            restore.current = true;
            setOpen(false);
          }}
        />
      ) : (
        <BattleAction
          ref={(button) => {
            if (button && restore.current) {
              restore.current = false;
              button.focus();
            }
          }}
          icon="edit"
          label="Correct a Value"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        />
      )}
    </BattleSection>
  );
}

function CorrectionForm({
  onBack,
  session,
  unitNames,
  paused,
  hidden = false,
  canRewind,
  onCorrect,
}: INetworkedGmCorrectionProps & {
  readonly onBack: () => void;
}): React.ReactElement {
  const closed = closedToGmCorrections(session);
  const [commandId, setCommandId] =
    useState<GmTacticalCommandId>('gm.set-damage');
  const [chosenUnit, setChosenUnit] = useState<string | null>(null);
  const [entered, setEntered] = useState<GmCombatInterventionCorrection>();
  const [sent, setSent] = useState<ISentOrder>();
  const [picker, setPicker] = useState<HTMLDivElement | null>(null);
  const [unitPicker, setUnitPicker] = useState<HTMLDivElement | null>(null);
  const [facts, setFacts] = useState<HTMLDivElement | null>(null);
  const back = (
    <BattleAction
      icon="arrow-left"
      label="Back to Match Details"
      onClick={onBack}
    />
  );
  const form = useFormInView<HTMLDivElement>('correct-a-value');
  const setCorrecting = useBattleSurface()?.setCorrecting;
  React.useLayoutEffect(() => {
    setCorrecting?.(true);
    return () => setCorrecting?.(false);
  }, [setCorrecting]);
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );

  const units = Array.from(unitNames, ([value, { full }]) => ({
    value,
    label: full,
  })).filter(({ value }) => session.currentState.units[value]);
  const display = GM_COMMAND_DISPLAY[commandId];
  const aboutUnit = display.scope === 'unit';
  const unitId =
    units.find(({ value }) => value === chosenUnit)?.value ??
    units[0]?.value ??
    null;
  const ctx = { selectedUnitId: unitId, activeUnitId: null };
  const correction = entered ?? currentValueCorrection(session, commandId, ctx);
  const { payloads, refusal } = plannedCorrection(
    { commandId, correction },
    (value) => getGmCorrectionRefusal(session, grid, value),
  );
  const toldToAll =
    commandId === 'gm.set-initiative' || commandId === 'gm.set-objective';
  const saved =
    !paused && refusal && sent && isRecorded(session, sent)
      ? hidden && !toldToAll
        ? 'Corrected. Each side is told only what it may know.'
        : 'Corrected. Every player sees the new value.'
      : undefined;
  const choose = (change: () => void): void => {
    setEntered(undefined);
    setSent(undefined);
    change();
  };

  return (
    <div
      ref={form}
      role="group"
      aria-label="Correct a Value"
      tabIndex={-1}
      className={styles.correction}
      data-correction-form=""
    >
      {closed ? (
        <BattleRow>
          {back}
          <span>{closed}</span>
        </BattleRow>
      ) : (
        <>
          <GmCorrectionEditor
            commandId={commandId}
            heading={{
              icon: <div className={styles.correctionPicker} ref={setPicker} />,
              label: display.title,
              // Named as the other GM host names it, so that the heading
              // and a field never share a name.
              title: display.label,
              fullUnit:
                aboutUnit && unitId ? unitNames.get(unitId)?.full : undefined,
            }}
            actions={
              <>
                {commandId === 'gm.correct-attack' && <div ref={setFacts} />}
                {back}
              </>
            }
            before={
              <>
                <ChoiceField
                  hideLabel
                  name="correction"
                  triggerHost={picker}
                  triggerIcon={display.icon}
                  label="Correction"
                  value={commandId}
                  options={CORRECTIONS}
                  onEdit={(value) =>
                    choose(() => setCommandId(value as GmTacticalCommandId))
                  }
                />
                {aboutUnit && unitId && (
                  <ChoiceField
                    hideLabel
                    name="unit"
                    triggerHost={unitPicker}
                    label="Unit"
                    value={unitId}
                    options={units}
                    onEdit={(value) => choose(() => setChosenUnit(value))}
                  />
                )}
              </>
            }
          >
            <GmFactsHost.Provider value={facts}>
              <GmValueEntry
                key={`${commandId}:${unitId}`}
                request={{ commandId, ctx }}
                session={session}
                onChange={(value) => {
                  setSent(undefined);
                  setEntered(value);
                }}
              />
            </GmFactsHost.Provider>
            {hidden && toldToAll && (
              <p className="px-2 text-sm">Every side is told this at once.</p>
            )}
            {hidden && endsBattle(session, payloads) && (
              <BattleRow role="alert">
                This ends the battle: no other side has a unit left. Everybody
                then sees everything that was hidden.
              </BattleRow>
            )}
          </GmCorrectionEditor>
          <BattleRow className={styles.verdict}>
            {aboutUnit && unitId && (
              <div className={styles.selectors}>
                <SideMark side={session.currentState.units[unitId].side} />
                <div ref={setUnitPicker} className="min-w-0 flex-1" />
              </div>
            )}
            <p
              role="status"
              className="min-w-0 px-2 text-sm empty:h-0"
              data-testid="gm-correction-status"
              data-recorded={saved ? '' : undefined}
              title={saved}
            >
              {saved ? (
                <>
                  <AppIcon name="check-circle" size="control" />
                  <span className="sr-only">{saved}</span>
                </>
              ) : paused ? (
                'The battle is paused.'
              ) : refusal === UNCHANGED ? null : refusal && sent ? (
                `Not corrected. ${roundWording(refusal)}`
              ) : canRewind && refusal?.endsWith(NOT_UNDONE) ? (
                `${refusal} Use Rewind Battle to go back to before the hit.`
              ) : (
                correctionReason(refusal)
              )}
            </p>
            <BattleAction
              icon="check"
              label="Correct"
              tone="primary"
              hidden={!!saved}
              disabled={paused || payloads.length === 0}
              onClick={() => {
                setSent({
                  payloads,
                  after: session.events.at(-1)?.sequence ?? -1,
                });
                onCorrect(payloads);
              }}
              data-testid="gm-correction-apply"
            />
          </BattleRow>
        </>
      )}
    </div>
  );
}
