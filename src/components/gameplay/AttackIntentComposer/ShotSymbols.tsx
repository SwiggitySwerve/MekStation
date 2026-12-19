/** The firing strip, map and compact Help share one symbol key.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { IToHitModifier } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { canonicalModifierKey } from '@/utils/gameplay/toHit/calculationAudit.modifiers';

import {
  CoverIcon,
  TerrainIcon,
} from '../HexMapDisplay/HexMapDisplay.controlIcons';
import { readShotCover, ShotCoverKind } from '../shotCover';
import { shotSymbols, type ShotSymbol } from './shotSymbolCatalog';

export function ShotIcon({
  symbol,
}: {
  readonly symbol: ShotSymbol;
}): React.ReactElement {
  const { path } = shotSymbols[symbol];
  switch (path) {
    case '@pilot':
      return <AppIcon name="pilot" size="inline" />;
    case '@heat':
      return <AppIcon name="flame" size="inline" />;
    case '@impact':
      return <AppIcon name="impact" size="inline" />;
    case '@lock':
      return <AppIcon name="lock" size="inline" />;
    case '@cover':
      return <CoverIcon size="inline" />;
    case '@terrain':
      return <TerrainIcon size="inline" />;
    case '@roll':
      return (
        <SvgIcon size="inline">
          <rect x="2.5" y="2.5" width="19" height="19" rx="4" />
          <g fill="currentColor" stroke="none">
            <circle cx="7.5" cy="7.5" r="1.65" />
            <circle cx="16.5" cy="7.5" r="1.65" />
            <circle cx="12" cy="12" r="1.65" />
            <circle cx="7.5" cy="16.5" r="1.65" />
            <circle cx="16.5" cy="16.5" r="1.65" />
          </g>
        </SvgIcon>
      );
    default:
      return (
        <SvgIcon size="inline">
          <path d={path} />
        </SvgIcon>
      );
  }
}

export function terrainSymbol(kind?: ShotCoverKind): ShotSymbol {
  switch (kind) {
    case ShotCoverKind.LightWoods:
      return 'light_woods';
    case ShotCoverKind.HeavyWoods:
      return 'heavy_woods';
    case ShotCoverKind.Smoke:
      return 'smoke';
    case ShotCoverKind.WoodsAndSmoke:
      return 'woods_and_smoke';
    default:
      return 'target_terrain';
  }
}

function isSymbol(key: string): key is ShotSymbol {
  return Object.prototype.hasOwnProperty.call(shotSymbols, key);
}

/** Preserve the actual source label and amount even for extension rules.
 * Only specialize a shared name when the projection carries the detail. */
export function shotModifierSymbol(modifier: IToHitModifier): ShotSymbol {
  const key = canonicalModifierKey(modifier);
  switch (key) {
    case 'gunnery_skill':
      return 'pilot';
    case 'partial_cover':
      return 'cover';
    case 'intervening_terrain':
      return 'obstruction';
    case 'target_terrain':
      return terrainSymbol(
        readShotCover(undefined, [modifier]).terrain[0]?.kind,
      );
    case 'precipitation': {
      const detail = modifier.description ?? '';
      if (/\bsnow(?:fall)?\b/i.test(detail)) return 'snow';
      if (/\brain\b/i.test(detail)) return 'rain';
      return 'precipitation';
    }
    default:
      return isSymbol(key) ? key : 'other';
  }
}

export function ShotReading({
  symbol,
  value,
  label,
  description,
  zero,
}: {
  readonly symbol: ShotSymbol;
  readonly value: string;
  readonly label?: string;
  readonly description?: string;
  readonly zero?: boolean;
}): React.ReactElement {
  const { name } = shotSymbols[symbol];
  const reading = (label ?? name) + ' ' + value;
  return (
    <span
      role="img"
      aria-label={reading}
      title={description ?? label ?? name}
      data-shot-symbol={symbol}
      data-benefit={value.startsWith('-') || undefined}
      data-zero={zero || undefined}
    >
      <ShotIcon symbol={symbol} />
      <b>{value}</b>
    </span>
  );
}

const groups = new Map<string, ShotSymbol[]>();
for (const key of Object.keys(shotSymbols)) {
  if (!isSymbol(key)) continue;
  const { group } = shotSymbols[key];
  const entries = groups.get(group) ?? [];
  entries.push(key);
  groups.set(group, entries);
}

function SymbolList({
  items,
  label,
}: {
  readonly items: readonly ShotSymbol[];
  readonly label: string;
}): React.ReactElement {
  return (
    <ul
      aria-label={label}
      className="text-text-theme-primary mt-3 grid grid-cols-2 gap-x-2 gap-y-2 text-xs"
    >
      {items.map((symbol) => (
        <li
          key={symbol}
          data-shot-symbol={symbol}
          className="flex items-center gap-1.5"
        >
          <ShotIcon symbol={symbol} />
          {shotSymbols[symbol].name}
        </li>
      ))}
    </ul>
  );
}

export function ShotSymbolKey(): React.ReactElement {
  return (
    <>
      {Array.from(groups, ([group, items]) =>
        group === shotSymbols.pilot.group ? (
          <SymbolList key={group} label="Shot symbols" items={items} />
        ) : (
          <details className="mt-2 text-xs" key={group}>
            <summary className="cursor-pointer py-1 font-semibold">
              {group}
            </summary>
            <SymbolList label={group} items={items} />
          </details>
        ),
      )}
    </>
  );
}
