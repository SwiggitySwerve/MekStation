/**
 * The sandbox battle's panel: what changes the whole battle on top, then every
 * place of both forces. A unit is brought back or taken away here; a press that
 * ends the battle so far asks first.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { SideMark } from '@/components/multiplayer/SideMark';
import { AppIcon } from '@/components/ui/AppIcon';
import { readMapMark } from '@/lib/sandbox/mapMarks';
import { rateMap, RATINGS } from '@/lib/sandbox/mapRating';
import { readSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import {
  type ISandboxPlace,
  useSandboxUnits,
} from '@/lib/sandbox/useSandboxUnits';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameSide, GameStatus } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

import type { IBattleFullscreen } from '../compactBattle/useBattleFullscreen';

import {
  BattleAction,
  BattleRow,
  BattleSection,
} from '../compactBattle/BattleWindow';
import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';
import { deriveLabelNames } from '../tabletop/labelNames';
import { SandboxResets } from './SandboxResets';
import { useResets, useResetsForm } from './useResetsForm';
import { type ISandboxAction, useSandboxActions } from './useSandboxActions';

const SIDES = [
  {
    side: 'player',
    mark: GameSide.Player,
    name: 'You',
    none: 'You have no units left.',
  },
  {
    side: 'opponent',
    mark: GameSide.Opponent,
    name: 'Enemy',
    none: 'The enemy has no units left.',
  },
] as const;

/** Each place's unit by name, with a number where a side has two of one. */
function usePlaceNames(): (unitId: string) => string {
  const units = useGameplaySelector((state) => state.session?.units) ?? [];
  const tags = deriveLabelNames(
    units.map(({ id, name, designName, side }) => ({
      unitId: id,
      name,
      designName,
      side,
      designation: name,
    })),
  );
  return (unitId) => {
    const name = units.find(({ id }) => id === unitId)?.name ?? unitId;
    const ordinal = tags.get(unitId)?.ordinal;
    return ordinal ? `${name} ${ordinal}` : name;
  };
}

/** A given rating: its colour on the picture and around it. A battle part paints no ground. */
const PRESSED = {
  good: 'aria-pressed:rounded-control aria-pressed:border aria-pressed:border-green-500 aria-pressed:text-green-400',
  bad: 'aria-pressed:rounded-control aria-pressed:border aria-pressed:border-red-500 aria-pressed:text-red-400',
} as const;

/** Good and Bad for the generated map being fought on. */
function MapRow(): React.ReactElement | null {
  const map = readSandboxSetup()?.map;
  const [, setRated] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  if (map?.kind !== 'generated') return null;
  const recipe = recipeText(map.recipe);
  const kept = readMapMark(recipe);
  return (
    <BattleRow className="flex-wrap gap-2">
      <span>{`Map ${map.recipe.seed}`}</span>
      {RATINGS.map(({ mark, label, icon }) => (
        <BattleAction
          key={mark}
          icon={icon}
          label={label}
          aria-pressed={kept?.mark === mark}
          className={PRESSED[mark]}
          onClick={() => {
            const written = rateMap(recipe, kept?.mark, mark, kept?.note ?? '');
            setUnsaved(!written);
            setRated((count) => count + 1);
          }}
        />
      ))}
      {unsaved && (
        <p role="alert" className="m-0 text-xs text-red-400">
          Not saved: this browser did not store it.
        </p>
      )}
    </BattleRow>
  );
}

function PlaceRow({
  place,
  name,
  onRespawn,
  onChooseHex,
  onTakeAway,
}: {
  readonly place: ISandboxPlace;
  readonly name: string;
  readonly onRespawn: () => void;
  readonly onChooseHex: () => void;
  readonly onTakeAway: () => void;
}): React.ReactElement {
  const { state, left, reason, canComeBack, canTakeAway } = place;
  return (
    <li
      data-sandbox-place={place.slot}
      className="flex min-h-11 items-center justify-between gap-2"
    >
      <span className="min-w-0">
        <span className="block truncate" title={name}>
          {name}
        </span>
        <span className="text-tactical-text-secondary block text-xs">
          {[state, `${plural(left, 'Spare')} Left`].filter(Boolean).join(' · ')}
        </span>
        {reason && (
          <span className="text-tactical-text-secondary block text-xs">
            {reason}
          </span>
        )}
      </span>
      <span className="flex shrink-0 gap-2">
        {state && (
          <>
            <BattleAction
              icon="shield-plus"
              label={`Respawn ${name}`}
              disabled={!canComeBack}
              onClick={onRespawn}
            />
            <BattleAction
              icon="location"
              label={`Choose Hex for ${name}`}
              disabled={!canComeBack}
              onClick={onChooseHex}
            />
          </>
        )}
        {canTakeAway && (
          <BattleAction
            icon="trash"
            tone="danger"
            label={`Take Away ${name}`}
            onClick={onTakeAway}
          />
        )}
      </span>
    </li>
  );
}

/** Draws nothing outside a sandbox battle that is being fought. */
export function SandboxPanel({
  fullscreen,
  dismiss,
}: {
  readonly fullscreen: IBattleFullscreen;
  /** The map is wanted: the panel closes. */
  readonly dismiss: () => void;
}): React.ReactElement | null {
  const units = useSandboxUnits();
  const actions = useSandboxActions(fullscreen.exit);
  const names = usePlaceNames();
  const form = useResetsForm((state) => state.shown);
  const setForm = useResetsForm((state) => state.setShown);
  const { on } = useResets();
  const [more, setMore] = useState(false);
  const [asking, setAsking] = useState<ISandboxAction>();
  const [refusal, setRefusal] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  /** The button to focus again once its question is left. */
  const cancelled = useRef<string>(undefined);
  useEffect(() => {
    if (asking || !cancelled.current) return;
    panel.current
      ?.querySelector<HTMLButtonElement>(`[data-tool="${cancelled.current}"]`)
      ?.focus();
    cancelled.current = undefined;
  }, [asking]);

  const finished = useGameplaySelector(
    (state) => state.session?.currentState.status === GameStatus.Completed,
  );
  if (!units || !actions || finished) return null;
  if (form) return <SandboxResets />;
  if (asking)
    return (
      <InlineOrderConfirmation
        takesOver
        title={asking.question}
        confirmLabel={asking.label}
        dangerConfirm
        testId={asking.testId}
        onDismiss={() => setAsking(undefined)}
        onCancel={() => {
          cancelled.current = asking.testId;
          setAsking(undefined);
        }}
        onConfirm={() => {
          setAsking(undefined);
          asking.run();
        }}
      >
        <p className="text-tactical-text-secondary text-xs">{asking.detail}</p>
      </InlineOrderConfirmation>
    );

  type Look = Pick<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    'className' | 'aria-expanded'
  > & { readonly tone?: 'danger' };
  const tool = (
    icon: AppIconName,
    label: string,
    id: string,
    onClick: () => void,
    look: Look = {},
  ) => (
    <BattleAction
      key={id}
      {...look}
      icon={icon}
      label={label}
      data-tool={id}
      onClick={onClick}
    />
  );
  const asked = (action: ISandboxAction, look?: Look) =>
    tool(
      action.icon,
      action.label,
      action.testId,
      () => setAsking(action),
      look,
    );
  const [reset, ...others] = actions;

  return (
    <BattleSection
      ref={panel}
      data-sandbox-panel
      data-whole-actions
      className="flex flex-col gap-2 px-3 pb-2 text-sm"
    >
      <BattleRow className="flex-wrap gap-2">
        {tool(
          'loop',
          on ? 'Automatic Resets: On' : 'Automatic Resets',
          'sandbox-resets',
          () => setForm(true),
          { className: on ? 'text-accent' : '' },
        )}
        {others.map((action) => asked(action))}
        {tool('more', 'More', 'sandbox-more', () => setMore(!more), {
          'aria-expanded': more,
        })}
      </BattleRow>
      {more && (
        <BattleRow className="flex-wrap gap-2">
          {tool('repair', 'Restore Everyone', 'sandbox-restore', () =>
            units.restoreEveryone(),
          )}
          {asked(reset!, {
            tone: 'danger',
            className: 'rounded-control border border-red-600',
          })}
        </BattleRow>
      )}
      <MapRow />
      {refusal && (
        <p role="alert" className="m-0 text-xs text-red-400">
          {refusal}
        </p>
      )}
      {SIDES.map(({ side, mark, name, none }) => {
        const places = units.places.filter((place) => place.side === side);
        return (
          <section key={side} aria-label={name}>
            <h3 className="m-0 flex items-center gap-2 font-semibold">
              <SideMark side={mark} compact />
              {name}
            </h3>
            {places.every((place) => place.state) && (
              <p className="text-tactical-text-secondary m-0 text-xs">
                {`${none} A new design needs Change Setup.`}
              </p>
            )}
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {places.map((place) => {
                const unitName = names(place.unitId);
                return (
                  <PlaceRow
                    key={place.slot}
                    place={place}
                    name={unitName}
                    onRespawn={() => setRefusal(units.respawn(place.slot))}
                    onTakeAway={() => setRefusal(units.takeAway(place.slot))}
                    onChooseHex={() => {
                      dismiss();
                      units.chooseHex(place.slot, unitName);
                    }}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="text-tactical-text-secondary m-0 text-xs">
        To move, turn or repair one unit, open Game Master Tools.
      </p>
    </BattleSection>
  );
}
