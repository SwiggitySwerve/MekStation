/**
 * The choices of a generated map: shape, landform, water, size, woods, hills and map
 * number, and what `children` adds. On a narrow screen they fold to one line.
 * The recipe is the state; every choice hands on a new one.
 */
import React, { useEffect, useId, useState } from 'react';

import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
  IBattlefieldSize,
} from '@/types/battlefield/Battlefield';
import type {
  ISiteProfile,
  Landform,
  SiteWater,
} from '@/types/battlefield/SiteProfile';

import {
  ActionMenu,
  Button,
  Dialog,
  IconButton,
  Input,
  Select,
  Textarea,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  SITE_LEVELS,
  type SiteLevel,
} from '@/utils/gameplay/battlefield/levels';
import { LEAST_RADIUS, sizeRefusal } from '@/utils/gameplay/battlefield/pairs';
import {
  readRecipe,
  recipeText,
  withSize,
} from '@/utils/gameplay/battlefield/recipe';
import {
  TRIAL_SITES,
  trialSite,
} from '@/utils/gameplay/battlefield/trialSites';
import { type IBoardSize, sizeOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

const SIZES: readonly { radius: BattlefieldRadius; label: string }[] = [
  { radius: 8, label: 'Small' },
  { radius: 12, label: 'Medium' },
  { radius: 17, label: 'Large' },
  { radius: 5, label: 'Tiny' },
];
const { long: LONG } = RECTANGLE_SIZES;
/** The hexagon that was made long last, to come back to. */
let hexagonBefore: BattlefieldRadius = SIZES[0]!.radius;

/** Steps between the start rows of the two sides, at the least. */
const startsApart = (size: IBoardSize): number =>
  startRowOf('player', size) - startRowOf('opponent', size);

/** A water as the player reads it. */
const waterName = (water: SiteWater): string =>
  water === 'dry_bed' ? 'Dry River Bed' : titleWords(water);
const LARGEST_SEED = 0xffffffff;
/** How long the copy icon stays a tick. */
const COPIED_MS = 2000;

interface ILevels {
  readonly woods?: SiteLevel;
  readonly hills?: SiteLevel;
}

/**
 * The woods and hills choice that makes a site's vegetation and relief; absent
 * where no choice does, as for a code of another site.
 */
function levelsOf(site: ISiteProfile): ILevels {
  const base = TRIAL_SITES[site.landform]?.[site.water];
  if (!base) return {};
  const made = (choice: { woods: SiteLevel; hills: SiteLevel }) =>
    trialSite(site.landform, site.water, choice);
  // Usual first: where nothing grows every choice of woods makes the same.
  const order: readonly SiteLevel[] = ['usual', 'less', 'more'];
  return {
    woods: order.find(
      (woods) => made({ woods, hills: 'usual' }).vegetation === site.vegetation,
    ),
    hills: order.find(
      (hills) => made({ woods: 'usual', hills }).relief === site.relief,
    ),
  };
}

/** A setting with one choice only, as text where its select would stand. */
function OnlyChoice({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): React.ReactElement {
  return (
    <dl>
      <dt className="text-text-theme-secondary mb-1 text-sm">{label}</dt>
      <dd className="text-text-theme-primary flex min-h-8 items-center text-sm pointer-coarse:min-h-11">
        {value}
      </dd>
    </dl>
  );
}

/** Woods or Hills; a site no choice makes reads "From Code". */
function LevelSelect({
  label,
  value,
  disabled,
  description,
  onChange,
}: {
  readonly label: string;
  readonly value?: SiteLevel;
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
        ...(value ? [] : [{ value: '', label: 'From Code', disabled: true }]),
        ...SITE_LEVELS.map((level) => ({
          value: level,
          label: titleWords(level),
        })),
      ]}
    />
  );
}

/**
 * The settings in one line, e.g. "Valley, River, Small, More Woods". A usual
 * level is left out.
 */
function summaryOf(
  { site, radius, halfWidth }: IBattlefieldRecipe,
  { woods, hills }: ILevels,
): string {
  const levels =
    woods || hills
      ? [
          { name: 'Woods', level: woods },
          { name: 'Hills', level: hills },
        ].flatMap(({ name, level }) => {
          if (!level) return [`${name} From Code`];
          return level === 'usual' ? [] : [`${titleWords(level)} ${name}`];
        })
      : ['From Code'];
  return [
    titleWords(site.landform),
    waterName(site.water),
    halfWidth === undefined
      ? SIZES.find((size) => size.radius === radius)?.label
      : 'Long',
    ...levels,
  ].join(', ');
}

/** Takes a pasted map code, or says why it cannot be used. */
function UseCodeDialog({
  onUse,
  onClose,
}: {
  readonly onUse: (recipe: IBattlefieldRecipe) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const use = () => {
    const read = readRecipe(code);
    if ('error' in read) return setError(read.error);
    onUse(read.recipe);
    onClose();
  };
  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Use Map Code"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!code.trim()} onClick={use}>
            Use Code
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          use();
        }}
      >
        <Input
          label="Map Code"
          value={code}
          error={error}
          autoComplete="off"
          onChange={(event) => {
            setCode(event.target.value);
            setError(undefined);
          }}
        />
      </form>
    </Dialog>
  );
}

export function GeneratedMapForm({
  recipe,
  onChange,
  open,
  onOpen,
  children,
}: {
  readonly recipe: IBattlefieldRecipe;
  /** `typed`: the number is still being typed. */
  readonly onChange: (recipe: IBattlefieldRecipe, typed?: boolean) => void;
  /**
   * Whether a narrow screen shows the settings. The page keeps it, for the form
   * is made anew when a map appears where none was.
   */
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const { site } = recipe;
  const size = sizeOf(recipe);
  const long = size.halfWidth !== undefined;
  const resize = (next: IBattlefieldSize) => onChange(withSize(recipe, next));
  /** Why the present site cannot be long; a long map's own is never refused. */
  const noLong = sizeRefusal(sizeOf(LONG), site);
  const landforms = (Object.keys(TRIAL_SITES) as Landform[]).map(
    (landform) => ({
      landform,
      // One that needs a larger hexagon is offered: choosing it takes that size.
      refusal: long ? sizeRefusal(size, { ...site, landform }) : undefined,
    }),
  );
  /** Why a landform is not offered on a board of this size. */
  const notOffered = landforms.find(({ refusal }) => refusal)?.refusal;
  const reasonId = useId();
  const { woods, hills } = levelsOf(site);
  // What is in the number field while it is being typed, for the seed it made;
  // a seed set any other way shows itself.
  const [typed, setTyped] = useState<{ text: string; of: number }>();
  const hintId = useId();
  const [using, setUsing] = useState(false);
  /** The code just copied; the tick shows while it is the map's code. */
  const [copied, setCopied] = useState('');
  const [byHand, setByHand] = useState<string>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const change = (next: Partial<IBattlefieldRecipe>, typing?: boolean) => {
    onChange({ ...recipe, ...next }, typing);
  };
  const place = (
    landform: Landform,
    water: SiteWater,
    levels: ILevels = { woods, hills },
  ) => {
    const least = LEAST_RADIUS[landform] ?? recipe.radius;
    change({
      site: trialSite(landform, water, {
        woods: levels.woods ?? 'usual',
        hills: levels.hills ?? 'usual',
      }),
      // A landform that needs a size takes it from a smaller map.
      radius: recipe.radius < least ? least : recipe.radius,
    });
  };
  const waters = Object.keys(TRIAL_SITES[site.landform] ?? {}) as SiteWater[];
  const refusalAt = (radius: BattlefieldRadius) =>
    sizeRefusal(sizeOf({ radius }), site);
  /** Why a size is greyed out for this landform, if one is. */
  const tooSmall = SIZES.map(({ radius }) => refusalAt(radius)).find(Boolean);
  const grows = site.plants !== 'none' || site.vegetation > 0;

  const copy = async () => {
    const code = recipeText(recipe);
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch {
      setByHand(code);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="flex items-center justify-between gap-2 text-left @2xl:hidden"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        {summaryOf(recipe, { woods, hills })}
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
      </Button>
      <div
        data-testid="map-settings"
        className={`${open ? 'grid' : 'hidden @2xl:grid'} grid-cols-2 items-start gap-2`}
      >
        <Select
          label="Map Shape"
          value={long ? 'long' : 'hexagon'}
          aria-describedby={noLong && reasonId}
          onChange={(event) => {
            if (event.target.value === 'long') {
              hexagonBefore = recipe.radius;
              resize(LONG);
            } else resize({ radius: hexagonBefore });
          }}
          options={[
            { value: 'hexagon', label: 'Hexagon' },
            { value: 'long', label: 'Long', disabled: !!noLong },
          ]}
        />
        {long ? (
          <OnlyChoice
            label="Size"
            value={`${2 * size.radius + 1} by ${2 * LONG.halfWidth + 1} Hexes`}
          />
        ) : (
          <Select
            label="Size"
            value={String(recipe.radius)}
            onChange={(event) => {
              const chosen = SIZES.find(
                ({ radius }) => String(radius) === event.target.value,
              );
              if (chosen) resize({ radius: chosen.radius });
            }}
            description={tooSmall}
            options={SIZES.map(({ radius, label }) => ({
              value: String(radius),
              label: `${label}, Radius ${radius}`,
              disabled: !!refusalAt(radius),
            }))}
          />
        )}
        {/* Under Map Shape and over Landform, whose options the reason is for. */}
        <p className="text-text-theme-secondary col-span-2 text-xs">
          {`The forces start ${startsApart(size)} hexes apart. `}
          <span id={reasonId}>{noLong ?? notOffered}</span>
        </p>
        <Select
          label="Landform"
          value={site.landform}
          aria-describedby={notOffered && reasonId}
          onChange={(event) => {
            const landform = event.target.value as Landform;
            const offered = Object.keys(
              TRIAL_SITES[landform] ?? {},
            ) as SiteWater[];
            const water = offered.includes(site.water)
              ? site.water
              : offered[0];
            if (water) place(landform, water);
          }}
          options={landforms.map(({ landform, refusal }) => ({
            value: landform,
            label: titleWords(landform),
            disabled: !!refusal,
          }))}
        />
        <div data-testid="generated-water">
          {waters.length > 1 ? (
            <Select
              label="Water"
              value={site.water}
              onChange={(event) =>
                place(site.landform, event.target.value as SiteWater)
              }
              options={waters.map((water) => ({
                value: water,
                label: waterName(water),
              }))}
            />
          ) : (
            <OnlyChoice label="Water" value={waterName(site.water)} />
          )}
        </div>
        <LevelSelect
          label="Woods"
          value={woods}
          disabled={!grows}
          description={grows ? undefined : 'Nothing grows here.'}
          onChange={(level) =>
            place(site.landform, site.water, { woods: level, hills })
          }
        />
        <LevelSelect
          label="Hills"
          value={hills}
          onChange={(level) =>
            place(site.landform, site.water, { woods, hills: level })
          }
        />
        <div className="col-span-2 flex items-start gap-2">
          {/* 12 characters and the field's own padding. */}
          <div className="w-[calc(12ch+1.75rem)] shrink-0">
            <Input
              label="Map Number"
              variant="compact"
              aria-describedby={hintId}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={
                typed?.of === recipe.seed ? typed.text : String(recipe.seed)
              }
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '');
                if (Number(digits) > LARGEST_SEED) return;
                const seed = digits ? Number(digits) : recipe.seed;
                setTyped({ text: digits, of: seed });
                if (digits) change({ seed }, true);
              }}
              onBlur={() => setTyped(undefined)}
            />
          </div>
          {/* Level with the field, under its label. */}
          <div className="mt-6 flex items-center gap-2">
            <IconButton
              icon={copied === recipeText(recipe) ? 'check' : 'copy'}
              label="Copy Map Code"
              onClick={() => void copy()}
            />
            <ActionMenu
              label="More Map Actions"
              items={[
                { label: 'Use Map Code', onSelect: () => setUsing(true) },
              ]}
            />
            <span role="status" className="sr-only">
              {copied === recipeText(recipe) ? 'Copied' : ''}
            </span>
          </div>
        </div>
        <p id={hintId} className="text-text-theme-secondary col-span-2 text-xs">
          The same number and settings give the same map.
        </p>
        <div className="col-span-2">{children}</div>
      </div>

      {using && (
        <UseCodeDialog onClose={() => setUsing(false)} onUse={onChange} />
      )}
      {byHand && (
        <Dialog
          isOpen
          onClose={() => setByHand(undefined)}
          title="Copy Map Code"
        >
          <Textarea
            label="Map Code"
            description="Copying is not allowed here. Select the code and copy it by hand."
            readOnly
            rows={5}
            className="break-all"
            value={byHand}
            onFocus={(event) => event.target.select()}
          />
        </Dialog>
      )}
    </div>
  );
}
