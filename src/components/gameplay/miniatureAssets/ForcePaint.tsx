import React, { useId, useRef } from 'react';

import { Button, Input, Select } from '@/components/ui';
import { GameSide } from '@/types/gameplay';

import { paintedPalette } from '../tabletop/mechPalette';
import { FACTION_PAINTS, TEAM_PAINT, type MiniaturePaint } from './paint';
import { setMiniaturePaint, useMiniaturePaint } from './preferences';

const channels = [
  ['armor', 'Armor'],
  ['trim', 'Trim'],
] as const;

const finishNames = { team: 'Team Colors', custom: 'Custom' };
const factionNames = new Map(
  FACTION_PAINTS.map(({ code, name }) => [code, name]),
);
const paintLabel = 'text-text-theme-primary text-sm font-semibold';

export function paintName(paint: MiniaturePaint): string {
  return paint.kind === 'faction'
    ? (factionNames.get(paint.code) ?? finishNames.team)
    : finishNames[paint.kind];
}

function PaintSample({
  color,
  label,
  small,
}: {
  readonly color: string;
  readonly label?: string;
  readonly small?: boolean;
}) {
  const name = label && label + ' ' + color;
  return (
    <span
      role={name ? 'img' : undefined}
      aria-label={name}
      title={name}
      className={
        'rounded-tag ring-text-theme-secondary shrink-0 ring-1 ' +
        (small ? 'size-4' : 'size-5')
      }
      style={{ backgroundColor: color }}
    />
  );
}

function PaintSwatches({
  colors,
  compact,
}: {
  readonly compact?: boolean;
  readonly colors: ReturnType<typeof paintedPalette>;
}) {
  return (
    <span className="text-text-theme-primary flex items-center gap-3 text-sm">
      {channels.map(([key, label]) => (
        <span key={key} className="inline-flex items-center gap-2">
          <PaintSample color={colors[key]} label={label} small={compact} />
          {!compact && <span aria-hidden="true">{label}</span>}
        </span>
      ))}
    </span>
  );
}

/** The current finish stays visible when the editor is closed. */
export function ForcePaintSummary(): React.ReactElement {
  const paint = useMiniaturePaint();
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2 text-sm">
      <span>{paintName(paint)}</span>
      <PaintSwatches
        compact
        colors={paintedPalette(GameSide.Player, false, paint)}
      />
    </span>
  );
}

/** This browser's force shares a finish across designs and printed models. */
export function ForcePaint({
  compact = false,
}: {
  /** The surrounding disclosure already names the editor. */
  readonly compact?: boolean;
}): React.ReactElement {
  const paint = useMiniaturePaint();
  const colors = paintedPalette(GameSide.Player, false, paint);
  const samples = paint.kind !== 'custom' && <PaintSwatches colors={colors} />;
  const select = useRef<HTMLSelectElement>(null);
  const id = useId();
  const note = useId();
  const choose = (value: string) => {
    if (value === 'team') setMiniaturePaint(TEAM_PAINT);
    else if (value === 'custom') {
      // Start from the displayed finish so either pigment can be kept.
      setMiniaturePaint({
        kind: 'custom',
        armor: colors.armor,
        trim: colors.trim,
      });
    } else setMiniaturePaint({ kind: 'faction', code: value });
  };
  return (
    <div className="@container min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor={id} className={compact ? 'sr-only' : paintLabel}>
          Force Paint
        </label>
        {!compact && samples}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-[1_1_11rem]">
          <Select
            id={id}
            ref={select}
            className={
              compact
                ? undefined
                : 'short-screen:scroll-mt-0 scroll-mt-48 sm:scroll-mt-0'
            }
            variant="compact"
            aria-describedby={note}
            value={paint.kind === 'faction' ? paint.code : paint.kind}
            onChange={(event) => choose(event.currentTarget.value)}
          >
            <option value="team">{finishNames.team}</option>
            <option value="custom">{finishNames.custom}</option>
            <optgroup label="Faction-Inspired">
              {FACTION_PAINTS.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </optgroup>
          </Select>
        </div>
        {paint.kind !== 'team' && (
          <Button
            type="button"
            className="shrink-0 @max-[20rem]:w-full"
            onClick={() => {
              setMiniaturePaint(TEAM_PAINT);
              select.current?.focus();
            }}
          >
            Use Team Colors
          </Button>
        )}
      </div>
      {compact && samples}
      {paint.kind === 'custom' && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
          {channels.map(([key, label]) => (
            <div key={key} className="min-w-0 space-y-1">
              <label htmlFor={id + key} className={paintLabel + ' block'}>
                {label}
              </label>
              <div className="relative">
                <Input
                  id={id + key}
                  type="color"
                  variant="compact"
                  aria-describedby={id + key + '-hex'}
                  value={paint[key]}
                  className="block cursor-pointer [&::-moz-color-swatch]:invisible [&::-webkit-color-swatch-wrapper]:invisible"
                  onChange={(event) =>
                    setMiniaturePaint({
                      ...paint,
                      [key]: event.currentTarget.value,
                    })
                  }
                />
                {/* The native picker keeps the entire field as its hit area. */}
                <span className="pointer-events-none absolute inset-0 flex items-center gap-2 px-2">
                  <PaintSample color={paint[key]} />
                  <span
                    id={id + key + '-hex'}
                    className="text-text-theme-primary font-mono text-sm"
                  >
                    {paint[key]}
                  </span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      <p id={note} className="text-text-theme-secondary text-sm">
        Your paint autosaves in this browser only. Base rings show teams.
      </p>
    </div>
  );
}
