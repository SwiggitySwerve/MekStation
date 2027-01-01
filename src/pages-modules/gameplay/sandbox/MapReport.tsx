/**
 * The marking row of a generated map: what was checked on it, Good and Bad,
 * the next and the previous map, and a note. Marks are kept in this browser.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { STAR_MAP_STATE_ID } from '@/components/gameplay/mapPicker/PlanetField';
import { Button, IconButton, Input } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  countMapMarks,
  type IMapMark,
  NOTE_LENGTH,
  readMapMark,
  saveMapMark,
} from '@/lib/sandbox/mapMarks';
import { rateMap, RATINGS } from '@/lib/sandbox/mapRating';
import {
  type BattlefieldResult,
  FIGURE_WARNINGS,
  type FigureWarning,
  type IBattlefield,
  type MapSide,
} from '@/types/battlefield/Battlefield';
import { plural } from '@/utils/formatting/plural';
import {
  type IOpeningFigures,
  isHeightWarned,
  OPENING_HEIGHT_LIMIT,
} from '@/utils/gameplay/battlefield/opening';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

/**
 * How a warned figure reads: its scale, unit and digits, and the sentence for
 * the side it leaves worse off. `south` is the player.
 */
interface IWording {
  readonly scale: number;
  readonly unit: string;
  readonly digits: number;
  readonly says: (value: string, side: MapSide) => string;
}

const WARNINGS: Record<FigureWarning, IWording> = {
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

/** The height gap between the units, warned about above the limit. */
const START_HEIGHT: IWording = {
  scale: 1,
  unit: ' levels',
  digits: 1,
  says: (value, side) =>
    `${side === 'south' ? 'Your' : "The enemy's"} units start ${value} lower on average.`,
};

/**
 * A warned figure and its limit, both rounded alike, with as many more digits
 * as it takes for two different values to read differently.
 */
function warningText(
  { scale, unit, digits, says }: IWording,
  value: number,
  limit: number,
  side: MapSide,
): string {
  const read = (of: number, places: number) => (of * scale).toFixed(places);
  let places = digits;
  while (
    places < 6 &&
    value !== limit &&
    read(value, places) === read(limit, places)
  )
    places++;
  return `${says(`${read(value, places)}${unit}`, side)} Limit ${read(limit, places)}${unit}.`;
}

/** What was found on a playable map that the player should know. */
export function warningsOf({
  tries,
  uneven,
  settlementDropped,
  worksDropped,
  warnings,
  figures,
}: IBattlefield): readonly string[] {
  return [
    ...(uneven
      ? [
          `No even map came in ${tries} tries, so one side has more height, woods or water.`,
        ]
      : []),
    ...(settlementDropped
      ? ['The town did not fit, so there are no buildings.']
      : []),
    ...(worksDropped
      ? ['The ramparts did not fit, so they were left out.']
      : []),
    ...warnings.map((name) =>
      warningText(
        WARNINGS[name],
        figures[name],
        FIGURE_WARNINGS[name],
        figures.behind[name],
      ),
    ),
  ];
}

/** The warning for units that start lower than the enemy's, if it is due. */
export function heightWarningOf(
  battlefield: Pick<IBattlefield, 'recipe'>,
  opening?: IOpeningFigures,
): readonly string[] {
  if (!isHeightWarned(opening, battlefield)) return [];
  const { heightGap, lower } = opening;
  return [warningText(START_HEIGHT, heightGap, OPENING_HEIGHT_LIMIT, lower)];
}

/** A warning of a map in a list, with its sign. */
export function MapWarning({
  text,
}: {
  readonly text: string;
}): React.ReactElement {
  return (
    <p className="text-text-theme-secondary text-xs">
      <AppIcon
        name="warning"
        size="inline"
        className="mr-1 inline text-amber-400"
      />
      {text}
    </p>
  );
}

/** Of a climb who holds the top and what the way up costs, else nothing. */
export function climbText({
  recipe: { site },
  figures: { startRise, wayUp },
}: IBattlefield): string | undefined {
  if (startRise === undefined || !wayUp) return undefined;
  const who =
    site.high === 'south'
      ? `You hold the top, ${startRise} levels above the enemy.`
      : `The enemy holds the top, ${startRise} levels above you.`;
  return `${who} The way up costs a 'Mech ${wayUp.walk} and a wheeled vehicle ${wayUp.wheeled} movement points.`;
}

/** How much of the two sides is in sight of the other: told, not warned. */
function sightText({ seen, pairs }: IOpeningFigures): string {
  if (seen === 0) return 'No unit sees an enemy at the start.';
  return `At the start ${seen} of ${plural(pairs, 'pair')} of units ${seen === 1 ? 'sees' : 'see'} each other.`;
}

/**
 * The result of the checks as one state: a line, what it warns of, and how
 * much the sides see of each other.
 */
function Checks({
  result,
  opening,
  drawing,
}: {
  readonly result: BattlefieldResult;
  readonly opening?: IOpeningFigures;
  readonly drawing?: number;
}): React.ReactElement {
  const warnings = result.ok
    ? [
        ...warningsOf(result.battlefield),
        ...heightWarningOf(result.battlefield, opening),
      ]
    : [];
  const fine = result.ok && warnings.length === 0;
  const title = !result.ok
    ? 'Not Playable'
    : fine
      ? 'Playable: both sides can reach each other on foot, on wheels, on tracks and by hovercraft.'
      : `Playable, ${plural(warnings.length, 'Warning')}`;
  const climb = result.ok && climbText(result.battlefield);
  const details = result.ok ? warnings : result.faults.map(({ text }) => text);
  const [icon, colour] = !result.ok
    ? (['error', 'text-red-400'] as const)
    : fine
      ? (['check-circle', 'text-green-400'] as const)
      : (['warning', 'text-amber-400'] as const);
  return (
    // Room for a result with a height warning and the sight line is kept, more
    // lines on a phone, so the buttons stay put when the opening is told and
    // from map to map.
    <div
      data-testid="map-checks"
      className="text-text-theme-secondary grid min-h-[6.25rem] text-sm md:min-h-20"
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
          {climb && <p>{climb}</p>}
          {details.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {result.ok && opening && <p>{sightText(opening)}</p>}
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

/** The colour of a rating that is given. */
export const PRESSED = {
  good: 'aria-pressed:border-green-700 aria-pressed:bg-green-700 aria-pressed:hover:bg-green-700 aria-pressed:text-white',
  bad: 'aria-pressed:border-red-600 aria-pressed:bg-red-600 aria-pressed:hover:bg-red-600 aria-pressed:text-white',
} as const;

/** The same colour under an icon that is not a button. */
export const RATED_FILL = {
  good: 'bg-green-700',
  bad: 'bg-red-600',
} as const;

/** Said where the browser did not keep a mark or a note. */
export const NOT_SAVED = 'Not saved: this browser did not store it.';

/**
 * Calls `act` for G, B or N on a wide screen, unless a field, list, dialog or
 * menu has the focus, the key is held or a modifier is down.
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
          'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"], [role="combobox"]',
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
  opening,
  drawing,
  waiting,
  onNewMap,
  onPrevious,
  onRated,
  saved,
  onUndo,
}: {
  readonly result: BattlefieldResult;
  /** The figures of the units chosen on this map; absent while checked. */
  readonly opening?: IOpeningFigures;
  /**
   * The number of the map being made. The one shown then takes no mark, and
   * its result, mark and note are not shown.
   */
  readonly drawing?: number;
  /** The star map is not here, so no other map can be asked for. */
  readonly waiting?: boolean;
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

  const rate = (next: IMapMark['mark']) => {
    if (busy) return;
    const written = rateMap(recipe, mark, next, note);
    if (!stored(written !== undefined) || !written) return;
    setState({ recipe, mark: written.mark, note });
    if (written.mark) onRated(written.mark);
  };
  useMarkingKeys((key) => {
    const rating = RATINGS.find((one) => one.key === key);
    if (rating) rate(rating.mark);
    if (key === 'N') onNewMap();
  });

  return (
    <div className="flex flex-col gap-2">
      <Checks result={result} opening={opening} drawing={drawing} />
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
            className={`inline-flex items-center gap-2 transition-none max-md:px-2 ${PRESSED[rating.mark]}`}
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
            disabled={waiting}
            aria-describedby={waiting ? STAR_MAP_STATE_ID : undefined}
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
          if (mark)
            stored(
              saveMapMark({
                recipe,
                mark,
                ...(event.target.value && { note: event.target.value }),
              }),
            );
        }}
      />
      {unsaved === recipe && (
        <p role="alert" className="text-sm text-red-400">
          {NOT_SAVED}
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
