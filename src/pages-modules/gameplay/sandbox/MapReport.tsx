/**
 * The marking row of a generated map: what was checked on it, Good and Bad,
 * the next and the previous map, and a note. Marks are kept in this browser.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { Button, IconButton, Input } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  countMapMarks,
  type IMapMark,
  NOTE_LENGTH,
  readMapMark,
  removeMapMark,
  saveMapMark,
} from '@/lib/sandbox/mapMarks';
import {
  type BattlefieldResult,
  FIGURE_WARNINGS,
  type FigureWarning,
  type IBattlefield,
  type MapSide,
} from '@/types/battlefield/Battlefield';
import { plural } from '@/utils/formatting/plural';
import { TRIES } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

/**
 * How each warned figure reads: its scale, unit and digits, and the sentence
 * for the side it leaves worse off. `south` is the player.
 */
const WARNINGS: Record<
  FigureWarning,
  {
    scale: number;
    unit: string;
    digits: number;
    says: (value: string, side: MapSide) => string;
  }
> = {
  walkDifference: {
    scale: 100,
    unit: '%',
    digits: 0,
    // The figure is a share of the longer walk, so it is how much shorter the
    // other one is, not how much farther this one is.
    says: (value, side) =>
      side === 'south'
        ? `Your side has the longer walk to the middle: the enemy's is ${value} shorter.`
        : `The enemy has the longer walk to the middle: yours is ${value} shorter.`,
  },
  coverDifference: {
    scale: 100,
    unit: ' points',
    digits: 0,
    says: (value, side) =>
      `${side === 'south' ? 'Your side' : 'The enemy'} has ${value} less cover.`,
  },
  heightDifference: {
    scale: 1,
    unit: ' levels',
    digits: 1,
    says: (value, side) =>
      `${side === 'south' ? 'Your' : "The enemy's"} half is ${value} lower on average.`,
  },
};

/**
 * A warned figure and its limit, both rounded alike, with as many more digits
 * as it takes for the two to read differently.
 */
function warningText(
  name: FigureWarning,
  value: number,
  side: MapSide,
): string {
  const { scale, unit, digits, says } = WARNINGS[name];
  const limit = FIGURE_WARNINGS[name];
  const read = (of: number, places: number) => (of * scale).toFixed(places);
  let places = digits;
  while (places < 6 && read(value, places) === read(limit, places)) places++;
  return `${says(`${read(value, places)}${unit}`, side)} Limit ${read(limit, places)}${unit}.`;
}

/** What was found on a playable map that the player should know. */
function warningsOf({
  uneven,
  settlementDropped,
  warnings,
  figures,
}: IBattlefield): readonly string[] {
  return [
    ...(uneven
      ? [
          `No even map came in ${TRIES} tries, so one side has more height, woods or water.`,
        ]
      : []),
    ...(settlementDropped
      ? ['The town did not fit, so there are no buildings.']
      : []),
    ...warnings.map((name) =>
      warningText(name, figures[name], figures.behind[name]),
    ),
  ];
}

/** The result of the checks as one state: a line and what it warns of. */
function Checks({
  result,
  drawing,
}: {
  readonly result: BattlefieldResult;
  readonly drawing?: number;
}): React.ReactElement {
  const warnings = result.ok ? warningsOf(result.battlefield) : [];
  const fine = result.ok && warnings.length === 0;
  const title = !result.ok
    ? 'Not Playable'
    : fine
      ? 'Playable: both sides can reach each other on foot, on wheels, on tracks and by hovercraft.'
      : `Playable, ${plural(warnings.length, 'Warning')}`;
  const details = result.ok ? warnings : result.faults.map(({ text }) => text);
  const [icon, colour] = !result.ok
    ? (['error', 'text-red-400'] as const)
    : fine
      ? (['check-circle', 'text-green-400'] as const)
      : (['warning', 'text-amber-400'] as const);
  return (
    // Room for a two-line result is kept, more lines on a phone, so the
    // buttons stay put from map to map.
    <div
      data-testid="map-checks"
      className="text-text-theme-secondary grid min-h-20 text-sm md:min-h-[3.75rem]"
    >
      {/* While the next map is drawn the old result only holds its room. */}
      <div
        className={`col-start-1 row-start-1 flex items-start gap-2 ${drawing === undefined ? '' : 'invisible'}`}
      >
        <AppIcon name={icon} size="inline" className={`mt-1 ${colour}`} />
        <div>
          <p className={result.ok ? 'text-text-theme-primary' : colour}>
            {title}
          </p>
          {details.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </div>
      {drawing !== undefined && (
        <p role="status" className="col-start-1 row-start-1">
          {`Drawing Map ${drawing}...`}
        </p>
      )}
    </div>
  );
}

const RATINGS = [
  {
    mark: 'good',
    label: 'Good',
    key: 'G',
    icon: 'thumb-up',
    on: 'aria-pressed:border-green-700 aria-pressed:bg-green-700 aria-pressed:hover:bg-green-700 aria-pressed:text-white',
  },
  {
    mark: 'bad',
    label: 'Bad',
    key: 'B',
    icon: 'thumb-down',
    on: 'aria-pressed:border-red-600 aria-pressed:bg-red-600 aria-pressed:hover:bg-red-600 aria-pressed:text-white',
  },
] as const;

/**
 * Calls `act` for G, B or N on a wide screen, unless a field, dialog or menu
 * has the focus, the key is held or a modifier is down.
 */
function useMarkingKeys(act: (key: string) => void): void {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { ctrlKey, metaKey, altKey, repeat, defaultPrevented } = event;
      if (ctrlKey || metaKey || altKey || repeat || defaultPrevented) return;
      if (!window.matchMedia('(min-width: 768px)').matches) return;
      const at = event.target instanceof Element ? event.target : null;
      if (
        at?.closest(
          'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"]',
        )
      )
        return;
      latest.current(event.key.toUpperCase());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The mark and note of one map as stored. */
const keptOf = (recipe: string) => {
  const kept = readMapMark(recipe);
  return { recipe, mark: kept?.mark, note: kept?.note ?? '' };
};

export function MapReport({
  result,
  drawing,
  onNewMap,
  onPrevious,
  onRated,
  saved,
  onUndo,
}: {
  readonly result: BattlefieldResult;
  /**
   * The number of the map being made. The one shown then takes no mark, and
   * its result, mark and note are not shown.
   */
  readonly drawing?: number;
  readonly onNewMap: () => void;
  /** Absent: there is no earlier map. */
  readonly onPrevious?: () => void;
  /** A mark was given, not taken away. */
  readonly onRated: (mark: IMapMark['mark']) => void;
  /** The rating that brought up this map, with `onUndo` to take it back. */
  readonly saved?: { readonly seed: number; readonly mark: IMapMark['mark'] };
  readonly onUndo?: () => void;
}): React.ReactElement {
  const recipe = recipeText(
    result.ok ? result.battlefield.recipe : result.recipe,
  );
  const [state, setState] = useState(() => keptOf(recipe));
  // Another map brings its own note and mark in the same draw.
  const kept = state.recipe === recipe ? state : keptOf(recipe);
  if (kept !== state) setState(kept);
  const { mark, note } = kept;
  const rated = countMapMarks();
  const busy = drawing !== undefined;
  /** The map whose last mark or note the browser did not take. */
  const [unsaved, setUnsaved] = useState<string>();
  const stored = (taken: boolean): boolean => {
    setUnsaved(taken ? undefined : recipe);
    return taken;
  };

  // Another tab may have marked a map: read again when this one is back.
  const [, setReturns] = useState(0);
  useEffect(() => {
    const reread = () => {
      setReturns((count) => count + 1);
      setState((shown) => {
        const now = keptOf(shown.recipe);
        if (now.mark) return now;
        // A note not yet kept stays; one whose mark is gone goes with it.
        return shown.mark ? now : shown;
      });
    };
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, []);

  const keep = (next: IMapMark['mark'], text: string) =>
    saveMapMark({ recipe, mark: next, ...(text && { note: text }) });
  const rate = (next: IMapMark['mark']) => {
    if (busy) return;
    if (mark === next) {
      if (stored(removeMapMark(recipe)))
        setState({ recipe, mark: undefined, note });
      return;
    }
    if (!stored(keep(next, note))) return;
    setState({ recipe, mark: next, note });
    onRated(next);
  };
  useMarkingKeys((key) => {
    const rating = RATINGS.find((one) => one.key === key);
    if (rating) rate(rating.mark);
    if (key === 'N') onNewMap();
  });

  return (
    <div className="flex flex-col gap-2">
      <Checks result={result} drawing={drawing} />
      {/* The last two go under the first where all four do not fit. */}
      <div className="flex flex-wrap items-center gap-2">
        {RATINGS.map((rating) => (
          <Button
            key={rating.mark}
            type="button"
            variant="secondary"
            title={`${rating.label} (${rating.key})`}
            aria-keyshortcuts={rating.key}
            aria-pressed={!busy && mark === rating.mark}
            disabled={busy}
            // No transition: the state shows the moment it is pressed.
            // Narrower on a phone, so the four buttons fit inside the card.
            className={`inline-flex items-center gap-2 transition-none max-md:px-2 ${rating.on}`}
            onClick={() => rate(rating.mark)}
          >
            <AppIcon name={rating.icon} size="inline" />
            {rating.label}
          </Button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {onPrevious && (
            <IconButton
              icon="arrow-left"
              label="Previous Map"
              className="border-edge-press border"
              onClick={onPrevious}
            />
          )}
          <Button
            type="button"
            variant="secondary"
            className="whitespace-nowrap max-md:px-2"
            title="New Map (N)"
            aria-keyshortcuts="N"
            onClick={onNewMap}
          >
            New Map
          </Button>
        </div>
      </div>
      <Input
        variant="compact"
        aria-label="Note"
        placeholder="Note"
        autoComplete="off"
        maxLength={NOTE_LENGTH}
        description={mark ? '\u00a0' : 'Kept once you rate the map.'}
        value={busy ? '' : note}
        disabled={busy}
        onChange={(event) => {
          setState({ recipe, mark, note: event.target.value });
          if (mark) stored(keep(mark, event.target.value));
        }}
      />
      {unsaved === recipe && (
        <p role="alert" className="text-sm text-red-400">
          Not saved: this browser did not store it.
        </p>
      )}
      {saved && (
        <p className="text-text-theme-primary flex items-center gap-2 text-sm">
          {`Map ${saved.seed} saved as ${saved.mark === 'good' ? 'Good' : 'Bad'}.`}
          <Button
            type="button"
            variant="ghost"
            // Over the ghost button's dimmed text.
            className="text-text-theme-primary!"
            onClick={onUndo}
          >
            Undo
          </Button>
        </p>
      )}
      {rated > 0 && (
        <p className="text-text-theme-secondary text-sm">
          {`Saved, ${plural(rated, 'map')} rated on this device`}
        </p>
      )}
    </div>
  );
}
