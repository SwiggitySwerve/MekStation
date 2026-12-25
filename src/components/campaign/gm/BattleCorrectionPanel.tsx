import React, { useEffect, useState } from 'react';

import type {
  BattleWinner,
  CorrectedUnitFate,
  IBattleCorrection,
  IBattleCorrectionLoss,
  ICorrectableBattle,
  ICorrectableBattlesResponse,
  ICorrectableUnit,
} from '@/types/campaign/BattleCorrection';
import type { ICampaign } from '@/types/campaign/Campaign';

import { toast } from '@/components/shared/Toast';
import {
  Button,
  ConfirmDialog,
  Input,
  LoadingState,
  Notice,
  Select,
} from '@/components/ui';
import {
  correctCountedBattle,
  loadCorrectableBattles,
} from '@/stores/campaign/correctCountedBattle';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from '../CampaignFactList';
import { WINNERS, winnerOf } from './BattleCorrectionHistory';

const DEADLY_HITS = 6;

const day = (iso: string): string => iso.slice(0, 10);
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The choices of one battle; what is left out stays as it was recorded. */
interface IDraft {
  readonly winner?: BattleWinner;
  readonly units: Readonly<Record<string, CorrectedUnitFate>>;
  readonly pilotHits: Readonly<Record<string, number>>;
}
const AS_RECORDED: IDraft = { units: {}, pilotHits: {} };

const hitsLabel = (hits: number): string =>
  hits >= DEADLY_HITS ? 'Killed' : plural(hits, 'hit');

/** What the game master changes, in words. */
function changesOf(battle: ICorrectableBattle, draft: IDraft): string[] {
  const units = battle.units.flatMap((unit) => {
    const fate = draft.units[unit.unitId];
    const hits = draft.pilotHits[unit.unitId];
    return [
      ...(fate
        ? [
            `${unit.name}: ${fate === 'destroyed' ? 'destroyed' : unit.company ? 'as it entered the battle' : 'got away'}`,
          ]
        : []),
      ...(hits !== undefined
        ? [`${unit.pilotName ?? unit.name}: ${hitsLabel(hits).toLowerCase()}`]
        : []),
    ];
  });
  return draft.winner === undefined
    ? units
    : [winnerOf(draft.winner).label, ...units];
}

function correctionOf({ winner, units, pilotHits }: IDraft): IBattleCorrection {
  return {
    ...(winner !== undefined && { winner }),
    ...(Object.keys(units).length > 0 && { units }),
    ...(Object.keys(pilotHits).length > 0 && { pilotHits }),
  };
}

/** `map` with `key` set, or without it when `value` is the recorded one. */
function withChoice<T>(
  map: Readonly<Record<string, T>>,
  key: string,
  value: T | undefined,
): Readonly<Record<string, T>> {
  const { [key]: _old, ...rest } = map;
  return value === undefined ? rest : { ...rest, [key]: value };
}

function UnitRow({
  unit,
  draft,
  onChange,
}: {
  readonly unit: ICorrectableUnit;
  readonly draft: IDraft;
  readonly onChange: (draft: IDraft) => void;
}): React.ReactElement {
  const { unitId, destroyed, company, canSpare, pilotName, pilotHits } = unit;
  const other: CorrectedUnitFate = destroyed ? 'spared' : 'destroyed';
  const recorded = destroyed ? 'Destroyed' : 'Not Destroyed';
  const lowest = Math.min(unit.pilotHitsBefore, pilotHits);
  return (
    <li
      className="border-border-theme-subtle flex flex-wrap items-end gap-3 border-t py-2"
      data-testid={`battle-correction-unit-${unitId}`}
    >
      <p className="text-text-theme-primary w-full text-sm sm:w-auto sm:min-w-[12rem] sm:flex-1">
        {unit.name}
        <span className="text-text-theme-secondary block text-xs">
          {company ? (pilotName ?? 'Your company') : 'Enemy'}
        </span>
      </p>
      <div className="min-w-[9rem] flex-1">
        <Select
          label="Unit"
          variant="compact"
          aria-label={`${unit.name}: unit`}
          value={draft.units[unitId] ?? ''}
          options={[
            { value: '', label: recorded },
            {
              value: other,
              label:
                other === 'destroyed'
                  ? 'Destroyed'
                  : !canSpare
                    ? 'Earlier Condition Unknown'
                    : company
                      ? 'As It Entered'
                      : 'Got Away',
              disabled: other === 'spared' && !canSpare,
            },
          ]}
          onChange={({ target }) =>
            onChange({
              ...draft,
              units: withChoice(
                draft.units,
                unitId,
                (target.value || undefined) as CorrectedUnitFate | undefined,
              ),
            })
          }
        />
      </div>
      {company && pilotName ? (
        <div className="min-w-[7rem] flex-1">
          <Select
            label="Pilot"
            variant="compact"
            aria-label={`${pilotName}: hits`}
            value={String(draft.pilotHits[unitId] ?? pilotHits)}
            options={Array.from(
              { length: DEADLY_HITS - lowest + 1 },
              (_, index) => ({
                value: String(lowest + index),
                label: hitsLabel(lowest + index),
              }),
            )}
            onChange={({ target }) => {
              const hits = Number(target.value);
              onChange({
                ...draft,
                pilotHits: withChoice(
                  draft.pilotHits,
                  unitId,
                  hits === pilotHits ? undefined : hits,
                ),
              });
            }}
          />
        </div>
      ) : (
        <div className="hidden min-w-[7rem] flex-1 sm:block" />
      )}
    </li>
  );
}

/** What going back takes away: the first thing the question says. */
function LossList({
  lost,
}: {
  readonly lost: IBattleCorrectionLoss;
}): React.ReactElement {
  const change = new Money(lost.balanceChange);
  const names = (label: string, list: readonly string[]) =>
    list.length > 0 ? [{ label, value: list.join(', ') }] : [];
  return (
    <CampaignFactList
      data-testid="battle-correction-loss"
      facts={[
        {
          label: 'Campaign Day',
          value: `${day(lost.from)} → ${day(lost.backTo)}`,
        },
        {
          label: 'Balance',
          value: `${lost.balanceChange > 0 ? '+' : ''}${change.format()}`,
        },
        { label: 'Transactions Lost', value: lost.transactions },
        {
          label: 'Later Battles That No Longer Count',
          value: lost.battleIds.length,
        },
        ...(lost.recountedBattleIds.length > 0
          ? [
              {
                label: 'Battles Of The Same Day, Counted Again',
                value: lost.recountedBattleIds.length,
              },
            ]
          : []),
        ...names('Pilots Gone Again', lost.pilots),
        ...names('Units Gone Again', lost.units),
        ...names('Missions Gone Again', lost.missions),
      ]}
    />
  );
}

/**
 * Lets the game master correct a battle the campaign has already counted. The
 * campaign goes back to its save from before that battle, so the question that
 * comes first says what is lost.
 */
export function BattleCorrectionPanel({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement {
  const { id } = campaign;
  const coop = Boolean(campaign.coopSession);
  const counted = campaign.processedBattleIds?.length ?? 0;
  const [listed, setListed] = useState<ICorrectableBattlesResponse | null>(
    null,
  );
  const [matchId, setMatchId] = useState<string | null>(null);
  const [draft, setDraft] = useState(AS_RECORDED);
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A battle that counts, or a correction, changes the list.
  useEffect(() => {
    if (coop || counted === 0) return;
    let current = true;
    loadCorrectableBattles(id).then(
      (next) => {
        if (current) setListed(next);
      },
      (failure) => {
        if (current) setError(messageOf(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [id, coop, counted]);

  const battles = listed?.battles ?? [];
  const battle =
    battles.find((entry) => entry.matchId === matchId) ?? battles[0];
  const changes = battle ? changesOf(battle, draft) : [];

  /** The list is read again, so the question shows what is lost by now. */
  const ask = async (): Promise<void> => {
    if (!battle) return;
    setBusy(true);
    setError(null);
    try {
      const next = await loadCorrectableBattles(id);
      setListed(next);
      if (next.battles.some((entry) => entry.matchId === battle.matchId)) {
        setMatchId(battle.matchId);
        setAsking(true);
      } else setError('This battle can no longer be corrected.');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const correct = async (): Promise<void> => {
    if (!battle || !listed) return;
    setBusy(true);
    setError(null);
    try {
      const waiting = await correctCountedBattle(id, {
        matchId: battle.matchId,
        baseVersion: listed.version,
        reason: reason.trim(),
        correction: correctionOf(draft),
      });
      setAsking(false);
      setDraft(AS_RECORDED);
      setReason('');
      setMatchId(null);
      if (waiting) setError(waiting);
      else
        toast({
          message: 'The battle was corrected and counted again.',
          variant: 'success',
        });
      setListed(await loadCorrectableBattles(id));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="border-border-theme space-y-3 rounded-md border p-4"
      data-testid="battle-correction"
    >
      <h2 className="text-text-theme-primary text-base font-semibold">
        Correct A Counted Battle
      </h2>
      {coop ? (
        <p className="text-text-theme-secondary text-sm">
          A battle of a co-op campaign cannot be corrected once it has counted.
        </p>
      ) : counted === 0 || (listed && !battle) ? (
        <p className="text-text-theme-secondary text-sm">
          No battle can be corrected. The campaign keeps a save from before each
          of its last ten battles.
        </p>
      ) : !battle ? (
        !error && <LoadingState message="Loading battles..." />
      ) : (
        <>
          <Notice tone="warning">
            The campaign goes back to its save from before this battle counted.
            Everything played since is lost.
          </Notice>
          <div className="flex flex-wrap gap-3">
            <div className="min-w-[16rem] flex-1">
              <Select
                label="Battle"
                value={battle.matchId}
                options={battles.map((entry) => ({
                  value: entry.matchId,
                  label: `${day(entry.countedOn)} ${entry.missionName ?? 'Battle'} (${winnerOf(entry.result.winner).label})`,
                }))}
                onChange={({ target }) => {
                  setMatchId(target.value);
                  setDraft(AS_RECORDED);
                }}
                data-testid="battle-correction-battle"
              />
            </div>
            <div className="min-w-[12rem] flex-1">
              <Select
                label="Result"
                value={String(draft.winner ?? battle.result.winner)}
                options={WINNERS.map(({ winner, label }) => ({
                  value: String(winner),
                  label,
                }))}
                onChange={({ target }) => {
                  const next = WINNERS.find(
                    ({ winner }) => String(winner) === target.value,
                  )?.winner;
                  const { winner: _old, ...rest } = draft;
                  setDraft(
                    next === undefined || next === battle.result.winner
                      ? rest
                      : { ...rest, winner: next },
                  );
                }}
                data-testid="battle-correction-winner"
              />
            </div>
          </div>
          <ul>
            {battle.units.map((unit) => (
              <UnitRow
                key={unit.unitId}
                unit={unit}
                draft={draft}
                onChange={setDraft}
              />
            ))}
          </ul>
          <Input
            label="Reason (Every Player Sees It)"
            value={reason}
            maxLength={500}
            onChange={({ target }) => setReason(target.value)}
            data-testid="battle-correction-reason"
          />
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => void ask()}
              isLoading={busy && !asking}
              disabled={changes.length === 0 || !reason.trim()}
              data-testid="battle-correction-ask"
            >
              See What Is Lost
            </Button>
          </div>
        </>
      )}
      {!asking && <Notice>{error}</Notice>}
      {battle && (
        <ConfirmDialog
          isOpen={asking}
          title="Go Back And Correct This Battle?"
          confirmLabel="Go Back And Correct"
          onConfirm={() => void correct()}
          onCancel={() => {
            setAsking(false);
            setError(null);
          }}
          busy={busy}
          error={error}
          confirmTestId="battle-correction-confirm"
        >
          <div className="space-y-3">
            <p>
              Everything played since {day(battle.lost.backTo)} is lost: days,
              battles, purchases, repairs and experience. This cannot be undone.
            </p>
            <LossList lost={battle.lost} />
            <div>
              <p className="text-text-theme-primary font-semibold">
                The Battle Then Counts Again As
              </p>
              <ul className="list-disc pl-5">
                {changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            </div>
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}
