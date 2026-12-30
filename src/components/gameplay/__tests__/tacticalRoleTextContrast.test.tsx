/**
 * Role-coloured text in the tactical unit inspector headers and the melee
 * forecast keeps WCAG AA contrast (4.5:1) on every skin's `--surface-base`,
 * and on the light print surface, measured from the real token values in
 * `src/styles/globals.css` and Tailwind's palette. Force and hit-chance cues
 * also carry accessible text, so colour is never the only signal.
 */

import { describe, it, expect } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import { GameSide } from '@/types/gameplay';

import type {
  FriendlyProjection,
  TargetProjection,
} from '../TacticalUnitInspector/TacticalUnitInspectorViewPrimitives';

import { BattleViewer } from '../battleSidesContext';
import {
  BattleSurface,
  type IBattleSurface,
} from '../compactBattle/BattleSurface';
import { PhysicalAttackPreview } from '../PhysicalAttackPanel.preview';
import { FriendlyView } from '../TacticalUnitInspector/TacticalUnitInspectorFriendlyView';
import { TargetView } from '../TacticalUnitInspector/TacticalUnitInspectorTargetViews';
import { buildAttackInput } from './addPhysicalAttackPhaseUI.smoke.test-helpers';

const ROOT = path.resolve(__dirname, '../../../..');
const GLOBALS = fs.readFileSync(
  path.join(ROOT, 'src/styles/globals.css'),
  'utf8',
);
const TAILWIND_THEME = fs.readFileSync(
  path.join(ROOT, 'node_modules/tailwindcss/theme.css'),
  'utf8',
);
const PRINT_START = GLOBALS.indexOf('@media print');
const SCREEN_CSS = GLOBALS.slice(0, PRINT_START);
const PRINT_CSS = GLOBALS.slice(PRINT_START);

type Rgb = readonly [number, number, number];

function hexToLinear(hex: string): Rgb {
  const n = hex.replace('#', '');
  const channel = (i: number): number => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(0), channel(2), channel(4)];
}

function oklchToLinear(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (v: number): number => Math.min(1, Math.max(0, v));
  return [
    clip(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clip(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clip(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

function parseColor(value: string, scope = SCREEN_CSS): Rgb {
  const v = value.trim();
  const ref = /^var\((--[a-z-]+)\)$/.exec(v);
  if (ref) return parseColor(firstDecl(scope, ref[1]), scope);
  if (v.startsWith('#')) return hexToLinear(v);
  const m = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(v);
  if (!m) throw new Error(`Unsupported colour ${v}`);
  return oklchToLinear(Number(m[1]) / 100, Number(m[2]), Number(m[3]));
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function firstDecl(css: string, name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (!m) throw new Error(`Missing ${name}`);
  return m[1];
}

const DARK_SURFACES = [
  ...SCREEN_CSS.matchAll(/--surface-base:\s*(#[0-9a-f]{6})/gi),
].map((m) => m[1]);
const PRINT_SURFACE = firstDecl(PRINT_CSS, '--surface-base');

/** Resolve a `text-*` utility to its screen and print colours. */
function resolveTextClass(cls: string): { screen: Rgb; print: Rgb } {
  const tactical = /^text-tactical-(.+)$/.exec(cls);
  if (tactical) {
    const token = `--tactical-${tactical[1]}`;
    const tacticalBlock = SCREEN_CSS.slice(SCREEN_CSS.indexOf('TACTICAL HUD'));
    return {
      screen: parseColor(firstDecl(tacticalBlock, token)),
      // Print inherits tactical aliases such as --tactical-danger from :root.
      print: parseColor(firstDecl(PRINT_CSS + tacticalBlock, token), PRINT_CSS),
    };
  }
  const palette = /^text-([a-z]+-\d{2,3})$/.exec(cls);
  if (palette) {
    const c = parseColor(firstDecl(TAILWIND_THEME, `--color-${palette[1]}`));
    return { screen: c, print: c };
  }
  throw new Error(`Unresolved text class ${cls}`);
}

function textClassOf(el: HTMLElement): string {
  const cls = el.className
    .split(/\s+/)
    .filter((c) => /^text-/.test(c) && !/^text-(xs|sm|lg|base|xl)$/.test(c));
  expect(cls).toHaveLength(1);
  return cls[0];
}

function minContrast(cls: string): number {
  const { screen: fg, print } = resolveTextClass(cls);
  const ratios = DARK_SURFACES.map((bg) => contrast(fg, parseColor(bg)));
  ratios.push(contrast(print, parseColor(PRINT_SURFACE)));
  return Math.min(...ratios);
}

const AA = 4.5;

const TARGET = {
  kind: 'target',
  unitId: 'opp-1',
  name: 'Marauder MAD-3R',
  chassis: null,
  chassisClass: null,
  isExact: false,
  heat: null,
  damageBand: 'pristine',
  totalArmorRemaining: null,
  totalStructureRemaining: null,
  prone: false,
  shutdown: null,
  destroyed: false,
} as unknown as TargetProjection;

const FRIENDLY = {
  kind: 'friendly',
  unitId: 'ally-1',
  name: 'Atlas AS7-D',
  chassis: 'atlas-as7-d',
  pilotName: 'Smith',
  gunnery: 4,
  piloting: 5,
  pilotWounds: 0,
  pilotConscious: true,
  heat: 0,
  totalArmorRemaining: 100,
  totalStructureRemaining: 50,
  movementThisTurn: 'stationary',
  hexesMoved: 0,
  weapons: [],
  criticalEffects: [],
  prone: false,
  shutdown: false,
  destroyed: false,
  isWithdrawing: false,
} as unknown as FriendlyProjection;

describe('tactical role text contrast', () => {
  it('measurement rejects the dark-on-dark classes Fable flagged (negative control)', () => {
    expect(DARK_SURFACES.length).toBeGreaterThanOrEqual(10);
    expect(minContrast('text-red-900')).toBeLessThan(2);
    expect(minContrast('text-blue-900')).toBeLessThan(2);
    expect(minContrast('text-blue-600')).toBeLessThan(AA);
  });

  it('opposing unit name meets AA on every surface and names its force', () => {
    render(<TargetView projection={TARGET} />);
    const name = screen.getByTestId('inspector-unit-name');
    expect(name.textContent).toBe('Marauder MAD-3R');
    expect(minContrast(textClassOf(name))).toBeGreaterThanOrEqual(AA);
    expect(
      within(screen.getByTestId('inspector-target')).getByText(
        'Opposing unit:',
      ),
    ).toHaveClass('sr-only');
  });

  it('keeps a readable name beside the distinct enemy mark when Alpha inherits Charlie’s colour', () => {
    const surface = {
      mapSides: new Map([[TARGET.unitId, GameSide.Player]]),
    } as unknown as IBattleSurface;
    render(
      <BattleViewer.Provider value={GameSide.Third}>
        <BattleSurface.Provider value={surface}>
          <TargetView projection={TARGET} />
        </BattleSurface.Provider>
      </BattleViewer.Provider>,
    );
    const name = screen.getByTestId('inspector-unit-name');
    expect(minContrast(textClassOf(name))).toBeGreaterThanOrEqual(AA);
    expect(name.firstChild).toHaveClass(
      '[--side-color:#a855f7]',
      'bg-(--side-color)',
    );
    expect(name).toHaveTextContent('Marauder MAD-3R');
  });

  it.each([
    'pristine',
    'lightly-damaged',
    'moderately-damaged',
    'heavily-damaged',
    'crippled',
  ] as const)(
    'shows %s armor at AA contrast until the unit is destroyed',
    (damageBand) => {
      const { rerender } = render(
        <TargetView projection={{ ...TARGET, damageBand }} />,
      );
      const band = screen.getByTestId('inspector-damage-band');
      expect(minContrast(textClassOf(band))).toBeGreaterThanOrEqual(AA);
      expect(screen.getByText('Overall Armor')).toBeVisible();
      expect(screen.getByText('Rough intel')).toBeVisible();
      rerender(
        <TargetView projection={{ ...TARGET, damageBand, destroyed: true }} />,
      );
      expect(screen.getByText('Destroyed')).toBeVisible();
      expect(screen.queryByTestId('inspector-damage-band')).toBeNull();
      expect(screen.queryByText('Overall Armor')).toBeNull();
      expect(screen.queryByText('Rough intel')).toBeNull();
      expect(screen.queryByTestId('inspector-armor')).toBeNull();
    },
  );

  it('does not identify a silhouette by its damage label', () => {
    render(
      <TargetView
        projection={{ ...TARGET, name: null, chassisClass: 'Light' }}
      />,
    );
    expect(screen.getByText('Condition')).toBeVisible();
    expect(screen.queryByText('Overall Armor')).toBeNull();
  });

  it('labels an exact infantry band by surviving troopers', () => {
    render(
      <TargetView
        projection={{ ...TARGET, isExact: true }}
        smallUnit={<span>Squad</span>}
      />,
    );
    expect(screen.getByText('Trooper Strength')).toBeVisible();
    expect(screen.queryByText('Overall Armor')).toBeNull();
  });

  it('allied unit name meets AA on every surface and names its force', () => {
    render(<FriendlyView projection={FRIENDLY} />);
    const name = screen.getByTestId('inspector-unit-name');
    expect(name.textContent).toBe('Atlas AS7-D');
    expect(minContrast(textClassOf(name))).toBeGreaterThanOrEqual(AA);
    expect(
      within(screen.getByTestId('inspector-friendly')).getByText(
        'Allied unit:',
      ),
    ).toHaveClass('sr-only');
  });

  it('melee forecast hit chance and damage meet AA and hit chance is labelled', () => {
    render(
      <PhysicalAttackPreview
        attackInput={buildAttackInput('punch')}
        onDeclare={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    const prob = screen.getByTestId('physical-forecast-prob');
    expect(prob.textContent).toMatch(/^\d+%$/);
    expect(minContrast(textClassOf(prob))).toBeGreaterThanOrEqual(AA);
    expect(
      within(screen.getByTestId('physical-forecast-tn-section')).getByText(
        'Hit chance',
      ),
    ).toHaveClass('sr-only');
    const damage = screen.getByTestId('physical-forecast-damage');
    expect(minContrast(textClassOf(damage))).toBeGreaterThanOrEqual(AA);
  });
});
