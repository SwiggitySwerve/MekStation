/**
 * The command dock, its withdraw/concede controls and the friendly record
 * sheet draw their colours from the shared tactical-* tokens in
 * globals.css, never from hard-coded hex values, and keep 44px controls
 * for coarse pointers with the dense 36px sizing behind `pointer-fine:`.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import React from 'react';

import * as DockTheme from '../TacticalActionDock/TacticalActionDock.theme';
import { WithdrawControl, WithdrawDisclosure } from '../WithdrawControl';

const GAMEPLAY_DIR = join(__dirname, '..');
const DOCK_DIR = join(GAMEPLAY_DIR, 'TacticalActionDock');

const OWNED_FILES = [
  ...readdirSync(DOCK_DIR)
    .filter((name) => /\.(ts|tsx)$/.test(name))
    .map((name) => join(DOCK_DIR, name)),
  ...[
    'RecordSheetPanels.styles.ts',
    'RecordSheetPanels.header.tsx',
    'RecordSheetPanels.sections.tsx',
    'RecordSheetDisplay.tsx',
    'WeaponRow.tsx',
    'ArmorPipRail.tsx',
    'WithdrawControl.tsx',
    'ConcedeButton.tsx',
  ].map((name) => join(GAMEPLAY_DIR, name)),
];

/** A Tailwind arbitrary value or variable holding a literal hex colour. */
const HEX_IN_CLASS = /-\[#[0-9a-fA-F]{3,8}\]|\[[^\]\s]*#[0-9a-fA-F]{3,8}/g;
/** White washes ignore the print palette; tokens carry it. */
const WHITE_WASH = /\b(?:bg|border|divide|ring|text)-white\/\[/g;

const TOUCH_HEIGHT = /^(min-h-11|h-11|size-11)$/;
const SUB_TOUCH_SIZE = /^(min-h|h|size)-([0-9]|10)(\.5)?$/;

function expectCoarseTouchTarget(className: string): void {
  const classes = className.split(/\s+/).filter(Boolean);
  expect(classes.some((name) => TOUCH_HEIGHT.test(name))).toBe(true);
  expect(classes.filter((name) => SUB_TOUCH_SIZE.test(name))).toEqual([]);
  expect(classes).toContain('lg:pointer-fine:min-h-9');
}

describe('tactical theme tokens', () => {
  it.each(OWNED_FILES.map((file) => [file.slice(GAMEPLAY_DIR.length + 1)]))(
    '%s uses tactical tokens instead of hard-coded colours',
    (relative) => {
      const source = readFileSync(join(GAMEPLAY_DIR, relative), 'utf8');
      expect(source.match(HEX_IN_CLASS) ?? []).toEqual([]);
      expect(source.match(WHITE_WASH) ?? []).toEqual([]);
    },
  );

  it('dock button tones are built from tactical tokens', () => {
    expect(DockTheme.DOCK_SURFACE).toContain('bg-tactical-surface');
    expect(DockTheme.ORDER_BUTTON).toContain('bg-tactical-surface-raised');
    expect(DockTheme.ADVANCE_BUTTON).toContain('text-tactical-primary');
    expect(DockTheme.RISKY_BUTTON).toContain('text-tactical-danger');
  });

  it.each([
    'ORDER_BUTTON',
    'ADVANCE_BUTTON',
    'RISKY_BUTTON',
    'GATED_BUTTON',
    'QUIET_BUTTON',
  ] as const)('%s keeps a 44px coarse-pointer target', (name) => {
    expectCoarseTouchTarget(DockTheme[name]);
  });

  it('withdraw controls keep 44px coarse-pointer targets', () => {
    render(
      <>
        <WithdrawControl
          unitId="u1"
          isWithdrawing={false}
          enabled
          onDeclareWithdrawal={() => {}}
        />
        <WithdrawDisclosure unitId="u2" onDeclareWithdrawal={() => {}} />
      </>,
    );
    expectCoarseTouchTarget(
      screen.getAllByTestId('withdraw-edge-north')[0].className,
    );
    expectCoarseTouchTarget(
      screen.getAllByTestId('withdraw-declare-button')[0].className,
    );
    expectCoarseTouchTarget(
      screen.getByTestId('withdraw-disclosure-toggle').className,
    );
  });
});
