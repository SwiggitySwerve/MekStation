/**
 * The choices of a generated map: planet, climate, landform, water, woods,
 * hills, settlement, size, works and map number, and what `children` adds. On a
 * narrow screen they fold to one line. The choice is the state (`siteChoice.ts` reads
 * and changes it); every change hands on a new one.
 */
import React, { useMemo, useState } from 'react';

import type {
  BattlefieldRadius,
  IWorksRequest,
} from '@/types/battlefield/Battlefield';
import type {
  IMapChoice,
  IMapPlace,
  ISiteLevels,
} from '@/types/battlefield/MapChoice';
import type { IClimateFacts } from '@/types/battlefield/SiteOptions';
import type { ValueSource } from '@/types/battlefield/SiteProfile';

import { Button, ReasonSelect, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  SITE_LEVELS,
  type SiteLevel,
} from '@/utils/gameplay/battlefield/levels';
import { worksRefusal } from '@/utils/gameplay/battlefield/pairs';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import {
  changeSite,
  choiceOf,
  type ChoiceKey,
  CHOICE_KEYS,
  choiceOptions,
  type IChangedSite,
  type ISiteChange,
  numberedMap,
  readSite,
  withWorks,
} from '@/utils/gameplay/battlefield/siteChoice';

import type { IPlanets } from './usePlanets';

import { LockedValue } from './LockedValue';
import { MapNumberRow } from './MapNumberRow';
import { PlanetField, StarMapFailed } from './PlanetField';

export interface IMapSize {
  readonly radius: BattlefieldRadius;
  readonly label: string;
}
/** The sizes a map is offered in unless a page gives its own. */
const SIZES: readonly IMapSize[] = [
  { radius: 8, label: 'Small' },
  { radius: 12, label: 'Medium' },
  { radius: 17, label: 'Large' },
  { radius: 5, label: 'Tiny' },
];
/** The player starts in the south and holds the works. */
const RAMPARTS: IWorksRequest = { kind: 'ramparts', holder: 'south' };
const RAMPARTS_LABEL = 'Ramparts';
/** A value of a list as the player reads it. */
const valueName = (value: string): string =>
  value === 'dry_bed' ? 'Dry River Bed' : titleWords(value);
/** The entry that leaves a value to the map number. */
const ANY = '';

/**
 * What another rule or player fixed, and who: "the host" reads "Set by the
 * host". `number` is the map itself, so it also closes Use Map Code.
 */
export type MapLocks = Partial<
  Record<ChoiceKey | keyof ISiteLevels | 'planet' | 'size' | 'number', string>
>;

export const lockedChoices = (
  locked: MapLocks | undefined,
): readonly ChoiceKey[] => CHOICE_KEYS.filter((key) => locked?.[key]);

/** The word after a value that the player did not choose, and what it means. */
const SOURCE_NOTES: Partial<
  Record<ValueSource, { readonly word: string; readonly text: string }>
> = {
  planet: { word: 'Planet', text: 'Planet: recorded for this world.' },
  planet_unpublished: {
    word: 'Planet, Unpublished',
    text: 'Planet, Unpublished: in the data of this world, but no published book gives it.',
  },
  drawn: { word: 'Drawn', text: 'Drawn: the map number decides it.' },
  assumed: {
    word: 'Usual',
    text: 'Usual: nobody recorded it, so the usual value stands.',
  },
};
const FROM_CODE = {
  word: 'From Code',
  text: 'From Code: it stays until you change a choice.',
};

/** Woods or Hills; of a site no choice makes it reads "From Code". */
function LevelSelect({
  label,
  value,
  unknown,
  disabled,
  description,
  onChange,
}: {
  readonly label: string;
  readonly value?: SiteLevel;
  /** What stands there without a value. */
  readonly unknown: string;
  readonly disabled?: boolean;
  readonly description?: string;
  readonly onChange: (level: SiteLevel) => void;
}): React.ReactElement {
  return (
    <Select
      label={label}
      value={value ?? ''}
      disabled={disabled}
      description={description}
      onChange={(event) => {
        const level = SITE_LEVELS.find((l) => l === event.target.value);
        if (level) onChange(level);
      }}
      options={[
        ...(value ? [] : [{ value: '', label: unknown, disabled: true }]),
        ...SITE_LEVELS.map((level) => ({
          value: level,
          label: titleWords(level),
        })),
      ]}
    />
  );
}

/**
 * The settings in one line, e.g. "Valley, River, Small, More Woods". What is
 * usual is left out: woods, hills, no works and a temperate climate without a
 * planet.
 */
function summaryOf(
  { recipe: { site, radius, works }, place }: IMapChoice,
  sizes: readonly IMapSize[],
  levels: ISiteLevels | undefined,
  planet: string | undefined,
): string {
  return [
    planet,
    !place && site.climate === 'temperate'
      ? undefined
      : valueName(site.climate),
    valueName(site.landform),
    valueName(site.water),
    sizes.find((size) => size.radius === radius)?.label,
    ...(levels
      ? (['woods', 'hills'] as const).map((key) =>
          levels[key] === 'usual'
            ? undefined
            : `${titleWords(levels[key])} ${titleWords(key)}`,
        )
      : [place ? undefined : 'From Code']),
    works && RAMPARTS_LABEL,
  ]
    .filter(Boolean)
    .join(', ');
}

/** What a change gave up, one sentence each, or why it was not made. */
function saidOf({ dropped, refused }: IChangedSite): readonly string[] {
  if (refused) return [`Not changed. ${refused}`];
  return dropped.map(
    ({ key, reason }) =>
      `${titleWords(key)} is now Any: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`,
  );
}

export interface IMapSiteFormProps {
  readonly value: IMapChoice;
  /** `typed`: the number is still being typed. */
  readonly onChange: (value: IMapChoice, typed?: boolean) => void;
  /** Offers the planets, and gives the facts of the chosen one. */
  readonly planets?: IPlanets;
  /** The world of the map, where the page chooses it and no planet is offered. */
  readonly facts?: IClimateFacts;
  readonly locked?: MapLocks;
  readonly sizes?: readonly IMapSize[];
  /** Only the sandbox: no other battle says who holds them (`WORKS_ELSEWHERE`). */
  readonly offersWorks?: boolean;
  /**
   * Whether a narrow screen shows the settings. The page keeps it, for the form
   * is made anew when a map appears where none was.
   */
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly children?: React.ReactNode;
}

export function MapSiteForm({
  value,
  onChange,
  planets,
  facts: given,
  locked,
  sizes = SIZES,
  offersWorks = false,
  open,
  onOpen,
  children,
}: IMapSiteFormProps): React.ReactElement {
  const { recipe, place, levels: kept } = value;
  const { site, radius } = recipe;
  const facts = planets ? planets.facts : given;
  /** The planet's facts are not here, so nothing can be asked of it. */
  const unread = !!place && !facts;
  const fixed = useMemo(() => lockedChoices(locked), [locked]);
  const { choices, levels } = useMemo(
    () => readSite({ recipe, levels: kept }, facts),
    [recipe, kept, facts],
  );
  // Asked again only for other choices: a typed number has the same ones.
  const chosen = JSON.stringify(
    CHOICE_KEYS.map((key) => (fixed.includes(key) ? site[key] : choices[key])),
  );
  const options = useMemo(() => {
    const values = JSON.parse(chosen) as readonly (string | null)[];
    return choiceOptions(
      Object.fromEntries(
        CHOICE_KEYS.flatMap((key, at) =>
          values[at] ? [[key, values[at]]] : [],
        ),
      ),
      radius,
      facts,
      fixed,
    );
  }, [chosen, radius, facts, fixed]);
  /** What the last change gave up, while its map is the one chosen. */
  const [said, setSaid] = useState<{
    readonly of: string;
    readonly lines: readonly string[];
  }>();
  const apply = (
    change: ISiteChange,
    at: IMapPlace | undefined,
    also?: string,
  ) => {
    const next = changeSite(value, facts, change, fixed);
    setSaid({
      of: recipeText(next.recipe),
      lines: [...(also && !next.refused ? [also] : []), ...saidOf(next)],
    });
    if (next.refused) return;
    onChange(choiceOf({ ...next, place: at }));
  };
  const goTo = (at: IMapPlace | undefined) => {
    const world = at ? { facts: planets?.factsOf(at) } : {};
    // Another planet decides its climate; another day of it changes none.
    if (!at || at.system === place?.system || locked?.climate)
      return apply({ world }, at);
    apply(
      { world, choices: { climate: undefined } },
      at,
      choices.climate || !levels
        ? 'Climate now follows the planet.'
        : undefined,
    );
  };
  const grows = site.plants !== 'none' || site.vegetation > 0;
  const lines = said?.of === recipeText(recipe) ? said.lines : [];

  /** One of the lists that `choiceOptions` gives. */
  const list = (key: ChoiceKey) => {
    const by = locked?.[key];
    if (by)
      return (
        <LockedValue label={titleWords(key)} by={by}>
          {valueName(site[key])}
        </LockedValue>
      );
    const source = site.sources[key];
    const known = source && SOURCE_NOTES[source];
    return (
      <ReasonSelect
        label={titleWords(key)}
        value={choices[key] ?? (known ? ANY : site[key])}
        shown={valueName(site[key])}
        // A code's planet is not told, so its words would mislead.
        note={known && !levels && !unread ? FROM_CODE : known}
        disabled={unread}
        options={[
          { value: ANY, label: 'Any' },
          ...options[key].map(({ value: name, reason }) => ({
            value: name,
            label: valueName(name),
            reason,
          })),
        ]}
        onChange={(name) =>
          apply({ choices: { [key]: name || undefined } }, place)
        }
      />
    );
  };
  const level = (key: keyof ISiteLevels) => {
    const by = locked?.[key];
    if (by)
      return (
        <LockedValue label={titleWords(key)} by={by}>
          {levels ? titleWords(levels[key]) : 'From Code'}
        </LockedValue>
      );
    const bare = key === 'woods' && !grows;
    return (
      <LevelSelect
        label={titleWords(key)}
        value={levels?.[key]}
        unknown={unread ? 'Not Known' : 'From Code'}
        disabled={unread || bare}
        description={bare ? 'Nothing grows here.' : undefined}
        onChange={(to) => apply({ levels: { [key]: to } }, place)}
      />
    );
  };
  const size = sizes.find((one) => one.radius === radius);
  const noWorks = worksRefusal(site.landform, radius);

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="flex items-center justify-between gap-2 text-left @2xl:hidden"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        {summaryOf(value, sizes, levels, planets?.selected?.name)}
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
      </Button>
      {/* Over the fold: it is why a planet's map cannot be changed. */}
      {planets?.state === 'failed' && (
        <StarMapFailed held={unread} onRetry={planets.retry} />
      )}
      <div
        data-testid="map-settings"
        className={`${open ? 'grid' : 'hidden @2xl:grid'} grid-cols-2 items-start gap-2`}
      >
        {planets && (
          <div className="col-span-2">
            <PlanetField
              place={place}
              planets={planets}
              lockedBy={locked?.planet}
              onChange={goTo}
            />
          </div>
        )}
        <div className="col-span-2">{list('climate')}</div>
        {list('landform')}
        <div data-testid="generated-water">{list('water')}</div>
        {(options.settlement.length > 1 || locked?.settlement) && (
          <div className="col-span-2">{list('settlement')}</div>
        )}
        <div aria-live="polite" className="col-span-2 empty:hidden">
          {lines.map((line) => (
            <p key={line} className="text-text-theme-primary text-sm">
              {line}
            </p>
          ))}
        </div>
        <div className="col-span-2">
          {locked?.size ? (
            <LockedValue label="Size" by={locked.size}>
              {size ? `${size.label}, Radius ${radius}` : `Radius ${radius}`}
            </LockedValue>
          ) : (
            <Select
              label="Size"
              value={String(radius)}
              disabled={unread}
              onChange={(event) => {
                const to = sizes.find(
                  (one) => String(one.radius) === event.target.value,
                );
                if (to) apply({ radius: to.radius }, place);
              }}
              options={sizes.map((one) => ({
                value: String(one.radius),
                label: `${one.label}, Radius ${one.radius}`,
              }))}
            />
          )}
        </div>
        {level('woods')}
        {level('hills')}
        {offersWorks && (
          <div className="col-span-2">
            <Select
              label="Works"
              value={recipe.works?.kind ?? 'none'}
              disabled={unread || !!noWorks}
              description={
                noWorks ??
                (recipe.works &&
                  "Earth banks that cover 'Mechs, with bunkers for troops.")
              }
              onChange={(event) =>
                onChange(
                  withWorks(
                    value,
                    event.target.value === RAMPARTS.kind ? RAMPARTS : undefined,
                  ),
                )
              }
              options={[
                { value: 'none', label: 'None' },
                { value: RAMPARTS.kind, label: RAMPARTS_LABEL },
              ]}
            />
          </div>
        )}
        <MapNumberRow
          recipe={recipe}
          disabled={unread}
          lockedBy={locked?.number}
          // A code would change what is locked.
          takesCodes={!Object.values(locked ?? {}).some(Boolean)}
          takesWorks={offersWorks}
          numbered={(seed) => numberedMap(value, seed, facts, fixed)}
          onNumber={(next) => onChange(next, true)}
          onCode={(used) => {
            const at = planets?.placeOf(used);
            onChange(choiceOf({ recipe: used, place: at }));
          }}
        />
        <div className="col-span-2">{children}</div>
      </div>
    </div>
  );
}
