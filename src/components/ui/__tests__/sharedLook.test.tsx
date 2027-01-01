/**
 * One corner, one edge and one inner space per role (`DESIGN-SYSTEM.md`), so
 * parts that stand side by side match.
 */
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';

import { ActionMenu } from '../ActionMenu';
import { Button } from '../Button';
import { Card, PressCard } from '../Card';
import { choiceClasses } from '../choice';
import { EmptyState } from '../EmptyState';
import { IconButton } from '../IconButton';
import { Input, Select } from '../Input';
import { Notice } from '../Notice';
import { PageFrame, PageLayout } from '../PageLayout';
import { Switch } from '../Switch';

/** `rounded`, `rounded-md`, ...: the corner classes of an element. */
const corners = (element: Element): string[] =>
  [...element.classList].filter((name) => /^rounded(-|$)/.test(name));

/** Looks under the pointer that a control keeps while it is off. */
const hoversWhileOff = (element: Element): string[] => {
  const names = [...element.classList];
  return names.filter((name) => {
    const look = /^(?:group-)?hover:(bg|border|text)-/.exec(name)?.[1];
    return (
      look &&
      !names.some((other) =>
        new RegExp(`^(?:group-)?disabled:(?:hover:)?${look}-`).test(other),
      )
    );
  });
};

describe('shared look', () => {
  it('answers the pointer only where a control can be used', () => {
    render(
      <>
        <PressCard disabled>Resolve</PressCard>
        <Button disabled>Load</Button>
        <Input aria-label="Turns" disabled />
        <Select aria-label="Era" options={[]} disabled />
        <Switch label="Fire" checked={false} disabled onChange={jest.fn()} />
      </>,
    );
    const card = screen.getByRole('button', { name: 'Resolve' });
    for (const part of [
      card,
      card.querySelector('[data-icon-name="chevron-right"]')!,
      screen.getByRole('button', { name: 'Load' }),
      screen.getByRole('textbox'),
      screen.getByRole('combobox'),
      screen.getByRole('switch'),
    ])
      expect(hoversWhileOff(part)).toEqual([]);
  });

  it('draws a switch as one box, with a knob that stands out on and off', () => {
    render(
      <>
        <Switch label="On" checked onChange={jest.fn()} />
        <Switch label="Off" checked={false} onChange={jest.fn()} />
      </>,
    );
    for (const [name, colour] of [
      ['On', 'bg-on-accent'],
      ['Off', 'bg-white'],
    ]) {
      const knob = screen.getByRole('switch', { name }).firstElementChild!;
      expect(knob.className).not.toMatch(/\bborder/);
      expect(knob.className.match(/\bbg-\S+/g)).toEqual([colour]);
    }
  });

  it('gives every control in a row the same corner', () => {
    render(
      <>
        <Button>Save</Button>
        <IconButton icon="edit" label="Edit" />
        <Input aria-label="Name" />
        <Input aria-label="Short" variant="compact" />
        <Select aria-label="Era" options={[]} />
      </>,
    );
    for (const control of [
      screen.getByRole('button', { name: 'Save' }),
      screen.getByRole('button', { name: 'Edit' }),
      screen.getByRole('textbox', { name: 'Name' }),
      screen.getByRole('textbox', { name: 'Short' }),
      screen.getByRole('combobox', { name: 'Era' }),
    ])
      expect(corners(control)).toEqual(['rounded-control']);
  });

  it('gives a field the height of the button beside it', () => {
    render(<Input aria-label="Name" />);
    expect(screen.getByRole('textbox')).toHaveClass(
      'md:pointer-fine:min-h-8',
      'min-h-[44px]',
    );
  });

  it('gives every box the same corner and inner space', () => {
    render(
      <>
        <Card data-testid="read">Read</Card>
        <Card data-testid="press" variant="interactive">
          Press
        </Card>
        <EmptyState title="Empty" data-testid="empty" />
      </>,
    );
    for (const id of ['read', 'press']) {
      expect(corners(screen.getByTestId(id))).toEqual(['rounded-box']);
      expect(screen.getByTestId(id)).toHaveClass('p-4');
      expect(screen.getByTestId(id).className).not.toMatch(/sm:p-/);
    }
    // Nothing in it, so nothing round it.
    expect(corners(screen.getByTestId('empty'))).toEqual([]);
    expect(screen.getByTestId('empty').className).not.toContain('border');
  });

  it('shows by its edge whether a card can be pressed', () => {
    render(
      <>
        <Card data-testid="read">Read</Card>
        <Card data-testid="press" variant="interactive">
          Press
        </Card>
      </>,
    );
    expect(screen.getByTestId('read')).toHaveClass('border-edge-box');
    expect(screen.getByTestId('press')).toHaveClass('border-edge-press');
  });

  it('gives a notice and an open menu the corner of a control', () => {
    render(
      <>
        <Notice tone="info" data-testid="notice">
          Text
        </Notice>
        <ActionMenu label="More" items={[]} />
      </>,
    );
    expect(corners(screen.getByText('Text').closest('.border')!)).toEqual([
      'rounded-control',
    ]);
  });

  it('starts every page at the same edges, narrow or not', () => {
    render(
      <>
        <PageLayout title="Wide" data-testid="wide">
          Text
        </PageLayout>
        <PageLayout title="Narrow" maxWidth="narrow" data-testid="narrow">
          Text
        </PageLayout>
        <PageFrame data-testid="own">Text</PageFrame>
      </>,
    );
    for (const id of ['wide', 'narrow', 'own']) {
      expect(screen.getByTestId(id)).toHaveClass('page-edges', 'py-6');
      expect(screen.getByTestId(id).innerHTML).not.toContain('mx-auto');
    }
  });

  it('marks the chosen one with the accent edge and tint, never a fill', () => {
    expect(choiceClasses(true)).toMatch(/border-accent .*bg-accent\/15/);
    expect(choiceClasses(false)).toMatch(/border-edge-press /);
  });

  it('keeps the press edge at 3:1 or more in every theme', () => {
    const css = readFileSync('src/styles/globals.css', 'utf8');
    const share = Number(
      /--edge-press: color-mix\(\s*in srgb,\s*var\(--border-strong\) (\d+)%/.exec(
        css,
      )![1],
    );
    const luminance = (rgb: number[]) =>
      rgb
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, k) => sum + v * [0.2126, 0.7152, 0.0722][k], 0);
    const themes = [...css.matchAll(/\n\.theme-([\w-]+) \{([^}]*)\}/g)].filter(
      ([, , body]) => body.includes('--border-strong'),
    );
    expect(themes.length).toBeGreaterThan(10);
    for (const [, name, body] of themes) {
      /** Red, green, blue and how solid the colour is. */
      const colour = (key: string) => {
        const value = new RegExp(`--${key}: ([^;]+);`).exec(body)![1];
        const [red, green, blue, solid = 1] = value.startsWith('#')
          ? value.match(/\w\w/g)!.map((v) => parseInt(v, 16))
          : value.match(/[\d.]+/g)!.map(Number);
        return { rgb: [red, green, blue], solid };
      };
      const rest = colour('border-default');
      const strong = colour('border-strong');
      const mix = (from: number, to: number) =>
        from + ((to - from) * share) / 100;
      const solid = mix(rest.solid, strong.solid);
      for (const surface of ['surface-deep', 'surface-base']) {
        const under = colour(surface).rgb;
        const edge = under.map(
          (v, k) => v * (1 - solid) + mix(rest.rgb[k], strong.rgb[k]) * solid,
        );
        const [dark, light] = [luminance(under), luminance(edge)].sort(
          (x, y) => x - y,
        );
        expect({
          name,
          surface,
          enough: (light + 0.05) / (dark + 0.05) >= 3,
        }).toEqual({ name, surface, enough: true });
      }
    }
  });
});
