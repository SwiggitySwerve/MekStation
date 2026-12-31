/**
 * The sandbox battle's panel: one row of tools for the whole battle, then every
 * place of both forces. A unit is brought back or taken away here; a press that
 * ends the battle so far asks first.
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
  // Spares matter for a unit that is lost, has used one, or has none.
  const counted = !!state || place.unitId !== place.slot || left === 0;
  const line = [state, counted && `${plural(left, 'Spare')} Left`]
    .filter(Boolean)
    .join(' · ');
  return (
    <li
      data-sandbox-place={place.slot}
      className="flex min-h-11 items-center justify-between gap-2"
    >
      <span className="min-w-0">
        <span className="block truncate" title={name}>
          {name}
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
      <span className="flex shrink-0 gap-2">
        {state && (
          <>
            <BattleAction
              icon="respawn"
              data-place-action="respawn"
              label={`Respawn ${name}`}
              disabled={!canComeBack}
              onClick={onRespawn}
            />
            <BattleAction
              icon="location-plus"
              label={`Choose Hex for ${name}`}
              disabled={!canComeBack}
              onClick={onChooseHex}
            />
          </>
        )}
        {canTakeAway && (
          <BattleAction
            icon="sign-out"
            data-place-action="take-away"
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
  const { sorted, onPointerDown } = useLostFirst(units?.places ?? []);
  /** The place whose button was pressed, and the button that follows it. */
  const followed = useRef<[slot: string, action: string]>(undefined);
  useEffect(() => {
    const [slot, action] = followed.current ?? [];
    if (!slot) return;
    followed.current = undefined;
    const next = panel.current?.querySelector<HTMLButtonElement>(
      `[data-sandbox-place="${slot}"] [data-place-action="${action}"]:not(:disabled)`,
    );
    (
      next ??
      panel.current?.querySelector<HTMLButtonElement>(
        '[data-tool="sandbox-resets"]',
      )
    )?.focus();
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
            cancelled.current = asking.testId;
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
            setAsking(action),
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
      {SIDES.map(({ side, mark, name, none }) => {
        const places = sorted.filter((place) => place.side === side);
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
                    onRespawn={() =>
                      press(place.slot, 'take-away', units.respawn)
                    }
                    onTakeAway={() =>
                      press(place.slot, 'respawn', units.takeAway)
                    }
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
    </BattleSection>
  );
}
