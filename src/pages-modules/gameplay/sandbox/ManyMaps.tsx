/**
 * The sheet of many maps: 24 small maps of the form's choices, made one after
 * the other, warned ones first, each to be rated Good or Bad. A press on a
 * picture opens that map alone.
 */
import React, {
  type MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal, flushSync } from 'react-dom';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { Button } from '@/components/ui';
import { type IMapMark, readMapMarks } from '@/lib/sandbox/mapMarks';
import { rateMap } from '@/lib/sandbox/mapRating';
import { type IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import { plural } from '@/utils/formatting/plural';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

import { GeneratedMapForm } from './GeneratedMapForm';
import { warnedFirst } from './mapOrder';
import { NOT_SAVED } from './MapReport';
import { MarkedMaps } from './MarkedMaps';
import { FailedMaps, MapTile } from './SheetMaps';
import { type IKeptSheet, SHEET, type Tile, useSheet } from './useSheet';

export type { IKeptSheet };

/** How many maps, and what is not right with some of them. */
function sumOf(maps: readonly Tile[]): string {
  if (maps.length === 0) return 'No maps made.';
  const warned = maps.filter(({ warnings }) => warnings.length).length;
  const failed = maps.filter(({ result }) => !result.ok).length;
  return [
    plural(maps.length, 'map'),
    warned > 0 && `${warned} with warnings`,
    failed > 0 && `${failed} without a playable map`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The time a map took on average, kept out of sight. */
const timeOf = (maps: readonly Tile[]): string | undefined =>
  maps.length
    ? `${Math.round(maps.reduce((sum, { ms }) => sum + ms, 0) / maps.length)} ms each`
    : undefined;

export function ManyMaps({
  recipe,
  typed,
  onChange,
  onOpen,
  forces,
  fightReason,
  onFightOn,
  bar,
  kept,
  options,
}: {
  /** The form's choices; its number is the first map of the sheet. */
  readonly recipe: IBattlefieldRecipe;
  /** The number is still being typed. */
  readonly typed?: boolean;
  readonly onChange: (recipe: IBattlefieldRecipe, typed?: boolean) => void;
  /** A picture was pressed; `first` is the first map of the sheet shown. */
  readonly onOpen: (recipe: IBattlefieldRecipe, first: number) => void;
  /** The units of both sides, for the check of each start and for a fight. */
  readonly forces: Pick<ISandboxSetup, 'player' | 'opponent'>;
  readonly fightReason?: string;
  readonly onFightOn: (recipe: IBattlefieldRecipe) => void;
  /** Where the page's bar takes what a phone keeps in reach. */
  readonly bar?: HTMLElement | null;
  readonly kept?: MutableRefObject<IKeptSheet | undefined>;
  /** The battle options, shown again among the marked maps on a phone. */
  readonly options?: React.ReactNode;
}): React.ReactElement {
  const choice = recipeText(recipe);
  /** The sheets gone on from the first one of this choice. */
  const [turned, setTurned] = useState({ of: choice, by: 0 });
  const by = turned.of === choice ? turned.by : 0;
  const first = (recipe.seed + by * SHEET) >>> 0;
  const sheet = useSheet({
    recipe: { ...recipe, seed: first },
    typed,
    forces,
    kept,
  });
  const { maps, done, list } = sheet;
  const [open, setOpen] = useState(false);

  const [marks, setMarks] = useState(readMapMarks);
  const [unsaved, setUnsaved] = useState(false);
  // Another tab may have marked a map.
  useEffect(() => {
    const reread = () => setMarks(readMapMarks());
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, []);
  const marking = useRef(sheet.mark);
  marking.current = sheet.mark;
  const rate = useCallback((code: string, pressed: IMapMark['mark']) => {
    marking.current();
    const given = readMapMarks().find((mark) => mark.recipe === code);
    const written = rateMap(code, given?.mark, pressed, given?.note ?? '');
    setUnsaved(!written);
    setMarks(readMapMarks());
  }, []);

  // Back from an opened map, it is shown again with the focus on it.
  useEffect(() => {
    const opened = kept?.current?.opened;
    const at = list.current?.querySelector<HTMLElement>(
      `[data-map="${opened}"]`,
    );
    if (!at || !kept?.current) return;
    kept.current.opened = undefined;
    at.scrollIntoView?.({ block: 'center' });
    at.focus({ preventScroll: true });
  }, [kept, list]);

  const playable = maps.filter(({ result }) => result.ok);
  const sorted = done ? warnedFirst(playable) : playable;
  const shown = sheet.held ? playable : sorted;
  const offered =
    sheet.held && sorted.some((tile, at) => tile !== playable[at]);
  const markOf = new Map(marks.map((mark) => [mark.recipe, mark.mark]));
  const given = maps.map((tile) => markOf.get(tile.code));
  const good = given.filter((mark) => mark === 'good').length;
  const bad = given.filter((mark) => mark === 'bad').length;
  const rated = good + bad > 0 ? `${good} good, ${bad} bad` : '';
  const made = `${maps.length} of ${SHEET}`;

  /** The place of the button over the sheet. */
  const above = useRef<HTMLDivElement>(null);
  /** The height of the sheet gone on from, kept while the next one is made. */
  const [floor, setFloor] = useState<{ of: string; px: number }>();
  const goOn = (below: boolean) => {
    if (!sheet.settled()) return;
    // Without it the page would jump as the old maps leave it.
    setFloor({
      of: `${choice} ${by + 1}`,
      px: list.current?.offsetHeight ?? 0,
    });
    flushSync(() => setTurned({ of: choice, by: by + 1 }));
    // The button under the sheet has gone with its maps.
    if (below) above.current?.querySelector('button')?.focus();
  };
  const warningsFirst = () => {
    flushSync(sheet.release);
    list.current?.querySelector<HTMLElement>('[data-map]')?.focus();
  };

  const next = (below = false) => (
    <Button type="button" variant="secondary" onClick={() => goOn(below)}>
      Next 24
    </Button>
  );
  const step = done ? (
    next()
  ) : (
    <Button type="button" variant="secondary" onClick={sheet.stop}>
      Stop
    </Button>
  );

  return (
    <div className="@container flex flex-col gap-3" data-testid="many-maps">
      {/* Narrow, so that the settings fold to one line at every width. */}
      <div className="@container max-w-md">
        <GeneratedMapForm
          recipe={recipe}
          onChange={onChange}
          open={open}
          onOpen={setOpen}
        />
      </div>
      {/* Said once when a sheet starts and once when it ends. */}
      <p role="status" className="sr-only">
        {done ? sumOf(maps) : `Making ${SHEET} maps`}
      </p>
      {/* As tall as its buttons from the start, so that no map moves. */}
      {/* On a phone it starts where the pictures do. */}
      <div className="-mx-6 flex min-h-8 items-center gap-2 @2xl:mx-0 pointer-coarse:min-h-11">
        <p
          // While the sheet is made a phone has the count in its bar alone.
          className={`text-text-theme-primary min-w-0 text-sm tabular-nums ${done ? '' : 'max-md:hidden'}`}
          data-testid="sheet-sum"
          title={done ? timeOf(maps) : undefined}
        >
          {done ? sumOf(maps) : made}
        </p>
        {rated && (
          <p className="text-text-theme-secondary text-sm tabular-nums max-md:hidden">
            {rated}
          </p>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {offered && (
            <Button type="button" variant="secondary" onClick={warningsFirst}>
              Warnings First
            </Button>
          )}
          <div ref={above} className="max-md:hidden">
            {step}
          </div>
        </div>
      </div>
      {bar &&
        createPortal(
          <>
            <p className="text-text-theme-primary min-w-0 flex-1 text-sm tabular-nums">
              {/* A finished sheet says its count over the pictures. */}
              {[done ? '' : made, rated].filter(Boolean).join(', ')}
            </p>
            {step}
          </>,
          bar,
        )}
      {unsaved && (
        <p role="alert" className="text-sm text-red-400">
          {NOT_SAVED}
        </p>
      )}
      {/* The card's own padding is given up on a phone, for wider pictures. */}
      <ul
        ref={list}
        style={{
          minHeight:
            !done && floor?.of === `${choice} ${by}` ? floor.px : undefined,
        }}
        className="-mx-6 grid grid-cols-2 content-start items-start gap-x-2 gap-y-3 @2xl:mx-0 @2xl:grid-cols-3 @2xl:gap-x-3 @3xl:grid-cols-4 @5xl:grid-cols-6"
      >
        {shown.map((tile) => (
          <MapTile
            key={tile.code}
            tile={tile}
            mark={markOf.get(tile.code)}
            onRate={rate}
            onOpen={(opened, seed) => {
              if (kept?.current) kept.current.opened = seed;
              onOpen(opened, first);
            }}
          />
        ))}
      </ul>
      <FailedMaps
        maps={maps.filter(({ result }) => !result.ok)}
        all={done && playable.length === 0}
      />
      {done && maps.length > 0 && (
        <div className="flex justify-end max-md:hidden">{next(true)}</div>
      )}
      <MarkedMaps
        marks={marks}
        forces={forces}
        fightReason={fightReason}
        onFightOn={onFightOn}
        options={options}
      />
    </div>
  );
}
