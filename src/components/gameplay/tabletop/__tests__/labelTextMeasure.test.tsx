/**
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { act, render } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { LABEL_PLATE_NORMAL } from '../labelLayout';
import { createLabelTextMeasure } from '../labelTextMeasure';
import { TabletopLabels } from '../TabletopLabels';

/** Fake 2D context: width depends on the font set, like a real canvas. */
function fakeContext(perChar: Record<string, number>, fonts: string[]) {
  const ctx = {
    font: '',
    measureText: (text: string) => {
      fonts.push(ctx.font);
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)?.[1] ?? 0);
      return { width: text.length * (perChar[String(px)] ?? 0) };
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function spyCanvas(perChar: Record<string, number>) {
  const fonts: string[] = [];
  const spy = jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation((() =>
      fakeContext(
        perChar,
        fonts,
      )) as unknown as HTMLCanvasElement['getContext']);
  return { spy, fonts };
}

afterEach(() => jest.restoreAllMocks());

describe('createLabelTextMeasure', () => {
  it('measures bold text at the plate font size with the given family', () => {
    const { fonts } = spyCanvas({ '13': 9, '11': 7.5 });
    const measure = createLabelTextMeasure('"Inter", sans-serif');
    expect(measure).not.toBeNull();
    expect(measure!('Commando', LABEL_PLATE_NORMAL)).toBe(72);
    expect(fonts.at(-1)).toBe('700 13px "Inter", sans-serif');
  });

  it('caches widths so repeated layouts do not re-measure', () => {
    const { fonts } = spyCanvas({ '13': 9 });
    const measure = createLabelTextMeasure('sans-serif')!;
    const before = fonts.length;
    measure('Warhammer', LABEL_PLATE_NORMAL);
    measure('Warhammer', LABEL_PLATE_NORMAL);
    expect(fonts.length - before).toBe(1);
  });

  it('returns null where no real text metrics exist (jsdom, SSR)', () => {
    // jest.setup's canvas mock reports width 0 for every string.
    expect(createLabelTextMeasure('sans-serif')).toBeNull();
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => null);
    expect(createLabelTextMeasure('sans-serif')).toBeNull();
  });
});

const token: IUnitToken = {
  unitType: TokenUnitType.Mech,
  unitId: 'c',
  name: 'Commando COM-2D',
  designation: 'COM-2D',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
};

function plateWidthRendered(container: HTMLElement): number {
  const rect = container.querySelector(
    '[data-testid="tabletop-label"] rect',
  ) as SVGRectElement;
  return Number(rect.getAttribute('width'));
}

describe('TabletopLabels measured plates', () => {
  const projection = createTabletopProjection([{ q: 0, r: 0 }], new Map(), 0);
  const n = LABEL_PLATE_NORMAL;

  it('widens a plate to the measured width of the real font after mount', async () => {
    spyCanvas({ '13': 9, '11': 7.5 });
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(
        <svg>
          <TabletopLabels tokens={[token]} projection={projection} scale={1} />
        </svg>,
      ));
    });
    // "Commando" is 8 chars: 72 measured vs 61 estimated.
    expect(plateWidthRendered(container)).toBe(n.textLeft + 72 + n.rightPad);
  });

  it('keeps the character estimate where text cannot be measured', async () => {
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(
        <svg>
          <TabletopLabels tokens={[token]} projection={projection} scale={1} />
        </svg>,
      ));
    });
    expect(plateWidthRendered(container)).toBe(
      n.textLeft + Math.ceil(8 * n.charPx) + n.rightPad,
    );
  });
});
