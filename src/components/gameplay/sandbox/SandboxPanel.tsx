/**
 * The sandbox battle's panel: one row of tools for the whole battle, the lost
 * units of both forces, then the standing ones by side. A unit is brought back
 * or taken away here; a press that cannot be taken back asks first.
 */
import React, { useEffect, useRef, useState } from 'react';

import { FOCUS_RING } from '@/components/gameplay/AttackIntentComposer/composer.theme';
import { SideMark } from '@/components/multiplayer/SideMark';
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
import { GmToolsLink } from '../compactBattle/GmToolsLink';
import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';
import { deriveLabelNames } from '../tabletop/labelNames';
import styles from './SandboxPanel.module.css';
import { SandboxResets } from './SandboxResets';
import { useLostFirst } from './useLostFirst';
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

/** Good and Bad for the generated map being fought on. */
function MapRating(): React.ReactElement | null {
  const map = readSandboxSetup()?.map;
  const [, setRated] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  if (map?.kind !== 'generated') return null;
  const recipe = recipeText(map.recipe);
  const kept = readMapMark(recipe);
  return (
    <span className="ml-auto flex">
      {RATINGS.map(({ mark, label, icon }) => (
        <BattleAction
          key={mark}
          icon={icon}
          label={label}
          aria-pressed={kept?.mark === mark}
          className={`${styles.rating} ${styles[mark]}`}
          onClick={() => {
            const written = rateMap(recipe, kept?.mark, mark, kept?.note ?? '');
            setUnsaved(!written);
            setRated((count) => count + 1);
          }}
        />
      ))}
      {unsaved && (
        <span role="alert" className="text-xs text-red-400">
          Not saved
        </span>
      )}
    </span>
  );
}

function PlaceRow({
  place,
  name,
  mark,
  onRespawn,
  onChooseHex,
  onTakeAway,
}: {
  readonly place: ISandboxPlace;
  readonly name: string;
  /** Whose unit it is, where the list's heading does not say. */
  readonly mark?: GameSide;
  readonly onRespawn: () => void;
  readonly onChooseHex: () => void;
  readonly onTakeAway: () => void;
}): React.ReactElement {
  const { state, left, linked, reason, canComeBack, canTakeAway } = place;
  // Spares matter for a unit that is lost, has used one, or has none. A unit
  // with C3 never had any, and its reason says so.
  const counted =
    !linked && (!!state || place.unitId !== place.slot || left === 0);
  const spares = left ? `${plural(left, 'Spare')} Left` : 'No Spares Left';
  const line = [state, counted && spares].filter(Boolean).join(' · ');
  return (
    <li
      data-sandbox-place={place.slot}
      data-sandbox-side={place.side}
      className="flex min-h-11 items-center justify-between gap-2"
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          {mark && <SideMark side={mark} compact />}
          <span className="truncate" title={name}>
            {name}
          </span>
        </span>
        {line && (
          <span className="text-tactical-text-secondary block text-xs">
            {line}
          </span>
        )}
        {reason && (
          <span className="text-tactical-text-secondary block text-xs">
            {reason}
          </span>
        )}
      </span>
      {/* Each button has its column in every row. */}
      <span
        data-place-actions
        className="grid shrink-0 grid-cols-[repeat(3,2.75rem)]"
      >
        {state ? (
          <BattleAction
            icon="respawn"
            data-place-action="respawn"
            label={`Respawn ${name}`}
            disabled={!canComeBack}
            onClick={onRespawn}
          />
        ) : (
          <span />
        )}
        {state ? (
          <BattleAction
            icon="location-plus"
            label={`Choose Hex for ${name}`}
            disabled={!canComeBack}
            onClick={onChooseHex}
          />
        ) : (
          <span />
        )}
        {canTakeAway ? (
          <BattleAction
            icon="sign-out"
            data-place-action="take-away"
            label={`Take Away ${name}`}
            onClick={onTakeAway}
          />
        ) : (
          <span />
        )}
      </span>
    </li>
  );
}

/** What the panel asks before it acts. */
type IQuestion = Pick<
  ISandboxAction,
  'question' | 'label' | 'detail' | 'testId' | 'run'
> & {
  /** The button the focus returns to after Cancel. */
  readonly opener: string;
};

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
  const [asking, setAsking] = useState<IQuestion>();
  const [refusal, setRefusal] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  /** The button to focus again once its question is left. */
  const cancelled = useRef<string>(undefined);
  useEffect(() => {
    if (asking || !cancelled.current) return;
    panel.current?.querySelector<HTMLButtonElement>(cancelled.current)?.focus();
    cancelled.current = undefined;
  }, [asking]);
  const { grouped, settled, onPointerDown } = useLostFirst(units?.places ?? []);
  /** The place whose button was pressed, and the button that follows it. */
  const followed = useRef<[slot: string, action: string]>(undefined);
  useEffect(() => {
    // Only once the row stands where it will: it may still move to the group.
    const [slot, action] = followed.current ?? [];
    if (!slot || !settled || asking) return;
    followed.current = undefined;
    const next =
      panel.current?.querySelector<HTMLButtonElement>(
        `[data-sandbox-place="${slot}"] [data-place-action="${action}"]:not(:disabled)`,
      ) ??
      panel.current?.querySelector<HTMLButtonElement>(
        '[data-tool="sandbox-resets"]',
      );
    next?.focus({ preventScroll: true });
    // The list stands at its very top, or else starts on a whole row.
    const list = next?.closest<HTMLElement>('[data-battle-scroll]');
    if (!next || !list) return;
    // A unit taken away has moved to the group at the top.
    if (action === 'respawn') list.scrollTop = 0;
    const view = list.getBoundingClientRect();
    const at = next.getBoundingClientRect();
    if (at.top < view.top || at.bottom > view.bottom)
      next.closest('li')?.scrollIntoView({ block: 'start' });
  });

  const finished = useGameplaySelector(
    (state) => state.session?.currentState.status === GameStatus.Completed,
  );
  if (!units || !actions || finished) return null;
  if (form) return <SandboxResets />;
  if (asking)
    return (
      // The question stands on the left edge the panel's parts share.
      <div className="w-full min-w-0 px-1">
        <InlineOrderConfirmation
          takesOver
          title={asking.question}
          confirmLabel={asking.label}
          dangerConfirm
          testId={asking.testId}
          onDismiss={() => setAsking(undefined)}
          onCancel={() => {
            cancelled.current = asking.opener;
            setAsking(undefined);
          }}
          onConfirm={() => {
            setAsking(undefined);
            asking.run();
          }}
        >
          <p className="text-tactical-text-secondary text-xs">
            {asking.detail}
          </p>
        </InlineOrderConfirmation>
      </div>
    );

  const tool = (
    icon: ISandboxAction['icon'],
    label: string,
    id: string,
    onClick: () => void,
    className = '',
  ) => (
    <BattleAction
      key={id}
      className={className}
      icon={icon}
      label={label}
      data-tool={id}
      onClick={onClick}
    />
  );
  /** A press on a place; its other button takes the focus if it was done. */
  const press = (
    slot: string,
    next: 'respawn' | 'take-away',
    act: (slot: string) => string | undefined,
  ): void => {
    const refused = act(slot);
    setRefusal(refused);
    if (!refused) followed.current = [slot, next];
  };

  /** Taking away a unit that cannot come back asks first. */
  const takeAway = (place: ISandboxPlace, name: string): void => {
    const act = (): void => press(place.slot, 'respawn', units.takeAway);
    if (place.left > 0) return act();
    setAsking({
      question: `Take away ${name}?`,
      label: 'Take Away',
      detail: 'It cannot come back in this battle.',
      testId: 'sandbox-take-away',
      run: act,
      opener: `[data-sandbox-place="${place.slot}"] [data-place-action="take-away"]`,
    });
  };
  const list = (places: readonly ISandboxPlace[], marked = false) => (
    // On a phone the rows stand a target apart.
    <ul className="m-0 flex list-none flex-col p-0 [@media(min-width:768px)_and_(min-height:500px)]:gap-2">
      {places.map((place) => {
        const unitName = names(place.unitId);
        return (
          <PlaceRow
            key={place.slot}
            place={place}
            name={unitName}
            mark={
              marked
                ? SIDES.find(({ side }) => side === place.side)!.mark
                : undefined
            }
            onRespawn={() => press(place.slot, 'take-away', units.respawn)}
            onTakeAway={() => takeAway(place, unitName)}
            onChooseHex={() => {
              dismiss();
              units.chooseHex(place.slot, unitName);
            }}
          />
        );
      })}
    </ul>
  );

  return (
    <BattleSection
      ref={panel}
      data-sandbox-panel
      data-whole-actions
      onPointerDown={onPointerDown}
      className="flex flex-col gap-2 px-3 pb-2 text-sm"
    >
      {/* Seven targets of 44px: no gap, so that they fit a 360px phone. The
          pictures start on the panel's left edge. */}
      <BattleRow data-sandbox-tools className="-mx-3 !gap-0 !pl-0">
        {tool(
          'loop',
          on ? 'Automatic Resets: On' : 'Automatic Resets',
          'sandbox-resets',
          () => setForm(true),
          on ? 'text-accent' : '',
        )}
        {actions.map((action) =>
          tool(action.icon, action.label, action.testId, () =>
            setAsking({
              ...action,
              opener: `[data-tool="${action.testId}"]`,
            }),
          ),
        )}
        <GmToolsLink
          iconOnly
          look={`text-tactical-text rounded-control grid size-11 shrink-0 place-items-center ${FOCUS_RING}`}
        />
        <MapRating />
      </BattleRow>
      {refusal && (
        <p role="alert" className="m-0 text-xs text-red-400">
          {refusal}
        </p>
      )}
      {grouped.size > 0 && (
        <section aria-label="Lost">
          <h3 className="m-0 font-semibold">Lost</h3>
          {list(
            units.places.filter(({ slot }) => grouped.has(slot)),
            true,
          )}
        </section>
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
            {list(places.filter(({ slot }) => !grouped.has(slot)))}
          </section>
        );
      })}
    </BattleSection>
  );
}
