/**
 * The sheet of many maps: 24 small maps of the form's choices, made one after
 * the other and listed worst first, each to be rated Good or Bad. A press on a
 * picture opens that map alone.
 */
import React, {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { IPlanets } from '@/components/gameplay/mapPicker/usePlanets';
import type { IMapChoice } from '@/types/battlefield/MapChoice';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { BattlefieldPicture } from '@/components/gameplay/BattlefieldPicture';
import { MapSiteForm } from '@/components/gameplay/mapPicker/MapSiteForm';
import { Button, IconButton, Textarea } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { type IMadeMap } from '@/lib/sandbox/makeMap';
import { makeMaps } from '@/lib/sandbox/mapBatch';
import { type IMapMark, readMapMarks } from '@/lib/sandbox/mapMarks';
import { rateMap, RATINGS } from '@/lib/sandbox/mapRating';
import { type IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import { plural } from '@/utils/formatting/plural';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { numberedMap } from '@/utils/gameplay/battlefield/siteChoice';

import { worstFirst } from './mapOrder';
import { mapPictureOf } from './mapPictureOf';
import { NOT_SAVED, PRESSED, warningsOf } from './MapReport';
import { MarkedMaps } from './MarkedMaps';

/** How many maps a sheet holds. */
const SHEET = 24;
/** A typed map number starts its sheet when the typing pauses. */
const TYPING_MS = 300;

/** A made map with what the sheet shows of it, worked out once. */
function tileOf(map: IMadeMap) {
  const { result } = map;
  const recipe = result.ok ? result.battlefield.recipe : result.recipe;
  return {
    ...map,
    recipe,
    code: recipeText(recipe),
    picture: result.ok ? mapPictureOf(result.battlefield) : undefined,
  };
}
type Tile = ReturnType<typeof tileOf>;

/** One map of the sheet. */
function MapTile({
  tile: { seed, result, picture, code },
  mark,
  onRate,
  onOpen,
}: {
  readonly tile: Tile;
  readonly mark?: IMapMark['mark'];
  readonly onRate: (code: string, pressed: IMapMark['mark']) => void;
  readonly onOpen: (seed: number) => void;
}): React.ReactElement {
  const name = `Map ${seed}`;
  return (
    <li data-testid="map-tile" className="flex min-w-0 flex-col gap-1">
      {/* The button lies over the picture, which may not be inside one. */}
      <div className="relative">
        {picture ? (
          <BattlefieldPicture picture={picture} label={name} still />
        ) : (
          <div className="bg-surface-raised border-edge-box rounded-tag flex aspect-[7/8] flex-col items-center justify-center gap-1 border p-2 text-center text-xs">
            <AppIcon name="error" className="size-4 text-red-400" />
            <p className="text-red-400">No playable map</p>
            <p className="text-text-theme-secondary">
              {(!result.ok && result.faults[0]?.text) ||
                'The map could not be generated.'}
            </p>
          </div>
        )}
        <button
          type="button"
          aria-label={`Open ${name}`}
          title="Open in One Map"
          onClick={() => onOpen(seed)}
          className="rounded-tag focus-visible:ring-accent absolute inset-0 cursor-pointer hover:ring-1 hover:ring-white/60 focus-visible:ring-2 focus-visible:outline-none"
        />
      </div>
      <div className="flex items-center justify-between gap-1">
        <p
          className="text-text-theme-primary min-w-0 truncate text-sm tabular-nums"
          data-testid="map-tile-number"
        >
          {name}
        </p>
        <div className="flex shrink-0 gap-1">
          {RATINGS.map((rating) => (
            <IconButton
              key={rating.mark}
              icon={rating.icon}
              label={`${rating.label}, ${name}`}
              aria-pressed={mark === rating.mark}
              className={`border-edge-press border transition-none ${PRESSED[rating.mark]}`}
              onClick={() => onRate(code, rating.mark)}
            />
          ))}
        </div>
      </div>
      {result.ok &&
        warningsOf(result.battlefield).map((text) => (
          <p key={text} className="text-text-theme-secondary text-xs">
            <AppIcon
              name="warning"
              size="inline"
              className="mr-1 inline text-amber-400"
            />
            {text}
          </p>
        ))}
    </li>
  );
}

/**
 * One line over the finished or stopped sheet, which is sorted: how many maps,
 * how many are not right, the time.
 */
function sumOf(maps: readonly Tile[]): string {
  if (maps.length === 0) return 'No maps made.';
  const warned = maps.filter(
    ({ result }) => result.ok && warningsOf(result.battlefield).length,
  ).length;
  const failed = maps.filter(({ result }) => !result.ok).length;
  const each = maps.reduce((sum, { ms }) => sum + ms, 0) / maps.length;
  const order = maps.length > 1 ? ', worst first' : '';
  return `${plural(maps.length, 'map')}${order}. ${warned} with warnings, ${failed} without a map, ${Math.round(each)} ms each.`;
}

/** Puts every mark on the clipboard, or shows the lines to copy by hand. */
function CopyMarks({
  marks,
}: {
  readonly marks: readonly IMapMark[];
}): React.ReactElement {
  const [done, setDone] = useState<{ text: string; byHand: boolean }>();
  const text = marks
    .map(({ recipe, mark, note }) => `${recipe}\t${mark}\t${note ?? ''}`)
    .join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone({ text, byHand: false });
    } catch {
      setDone({ text, byHand: true });
    }
  };
  const copied = done?.text === text && !done.byHand;
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => void copy()}>
        Copy All Marks
      </Button>
      <span role="status" className="text-text-theme-secondary text-sm">
        {copied ? 'Copied' : ''}
      </span>
      {done?.byHand && (
        <div className="w-full">
          <Textarea
            label="All Marks"
            description="Copying is not allowed here. Select the lines and copy them by hand."
            readOnly
            rows={4}
            className="break-all"
            value={text}
            onFocus={(event) => event.target.select()}
          />
        </div>
      )}
    </>
  );
}

export function ManyMaps({
  value,
  planets,
  from,
  typed,
  onChange,
  onOpen,
  forces,
  fightReason,
  onFightOn,
}: {
  /** The form's choices; its number is the first map of the first sheet. */
  readonly value: IMapChoice;
  readonly planets: IPlanets;
  /** The first map to open on, where that is a later sheet. */
  readonly from?: number;
  /** The number is still being typed. */
  readonly typed?: boolean;
  readonly onChange: (value: IMapChoice, typed?: boolean) => void;
  /** A picture was pressed; `first` is the first map of the sheet shown. */
  readonly onOpen: (map: IMapChoice, first: number) => void;
  /** The units of both sides, for a fight on a compared map. */
  readonly forces: Pick<ISandboxSetup, 'player' | 'opponent'>;
  readonly fightReason?: string;
  readonly onFightOn: (recipe: IBattlefieldRecipe) => void;
}): React.ReactElement {
  const { recipe, place, levels, works } = value;
  const { seed } = recipe;
  const { facts } = planets;
  /** Each number is another place of a planet: its facts come first. */
  const waiting = !!place && !facts;
  const choice = JSON.stringify([
    recipeText(recipe),
    levels,
    works,
    facts && place,
  ]);
  /** The first map of the sheet gone on to with this choice. */
  const [turned, setTurned] = useState({ of: choice, first: from ?? seed });
  const first = turned.of === choice ? turned.first : seed;
  const run = `${choice} ${first}`;
  const delay = typed ? TYPING_MS : 0;
  const [sheet, setSheet] = useState<{ run: string; maps: readonly Tile[] }>({
    run,
    maps: [],
  });
  const [stopped, setStopped] = useState<string>();
  const stop = useRef<() => void>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setSheet({ run, maps: [] });
    setStopped(undefined);
    if (waiting) return;
    let end: (() => void) | undefined;
    const timer = setTimeout(() => {
      const recipes = Array.from(
        { length: SHEET },
        (_, at) =>
          numberedMap({ recipe, levels, works }, (first + at) >>> 0, facts)
            .recipe,
      );
      end = makeMaps(recipes, (map) => {
        const tile = tileOf(map);
        // A transition, so that a press is answered while a picture is drawn.
        // A late answer of an earlier choice is not of this sheet.
        startTransition(() =>
          setSheet((now) =>
            now.run === run ? { ...now, maps: [...now.maps, tile] } : now,
          ),
        );
      });
    }, delay);
    stop.current = () => {
      clearTimeout(timer);
      end?.();
    };
    return () => stop.current?.();
  }, [run, recipe, levels, works, facts, waiting, first, delay]);

  const [marks, setMarks] = useState(readMapMarks);
  const [unsaved, setUnsaved] = useState(false);
  // Another tab may have marked a map.
  useEffect(() => {
    const reread = () => setMarks(readMapMarks());
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, []);
  const rate = useCallback((code: string, pressed: IMapMark['mark']) => {
    const given = readMapMarks().find((mark) => mark.recipe === code);
    const written = rateMap(code, given?.mark, pressed, given?.note ?? '');
    setUnsaved(!written);
    setMarks(readMapMarks());
  }, []);

  // Until the effect of a new choice has run, the sheet is of the old one.
  const made = sheet.run === run ? sheet.maps : [];
  const done = made.length === SHEET || stopped === run;
  const shown = done ? worstFirst(made) : made;
  const markOf = new Map(marks.map((mark) => [mark.recipe, mark.mark]));
  const given = shown.map((tile) => markOf.get(tile.code));
  const good = given.filter((mark) => mark === 'good').length;
  const bad = given.filter((mark) => mark === 'bad').length;

  return (
    <div className="@container flex flex-col gap-3" data-testid="many-maps">
      {/* Narrow, so that the settings fold to one line at every width. */}
      <div className="@container max-w-md">
        <MapSiteForm
          value={value}
          planets={planets}
          offersWorks
          onChange={onChange}
          open={open}
          onOpen={setOpen}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p
          className="text-text-theme-primary min-w-0 text-sm tabular-nums"
          data-testid="sheet-sum"
        >
          {waiting
            ? planets.state === 'failed'
              ? 'No maps without the star map.'
              : 'Waiting for the star map'
            : done
              ? sumOf(made)
              : `${made.length} of ${SHEET}`}
        </p>
        {good + bad > 0 && (
          <p className="text-text-theme-secondary text-sm tabular-nums">
            {`${good} good, ${bad} bad`}
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {marks.length > 0 && <CopyMarks marks={marks} />}
          {waiting ? null : done ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setTurned({ of: choice, first: (first + SHEET) >>> 0 })
              }
            >
              Next 24
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                stop.current?.();
                setStopped(run);
              }}
            >
              Stop
            </Button>
          )}
        </div>
      </div>
      {unsaved && (
        <p role="alert" className="text-sm text-red-400">
          {NOT_SAVED}
        </p>
      )}
      {/* The card's own padding is given up on a phone, for wider pictures. */}
      <ul className="-mx-6 grid grid-cols-2 items-start gap-x-2 gap-y-3 @2xl:mx-0 @2xl:grid-cols-3 @2xl:gap-x-3 @3xl:grid-cols-4 @5xl:grid-cols-6">
        {shown.map((tile) => (
          <MapTile
            key={tile.code}
            tile={tile}
            mark={markOf.get(tile.code)}
            onRate={rate}
            onOpen={(number) =>
              onOpen(numberedMap(value, number, facts), first)
            }
          />
        ))}
      </ul>
      <MarkedMaps
        marks={marks}
        forces={forces}
        fightReason={fightReason}
        onFightOn={onFightOn}
      />
    </div>
  );
}
