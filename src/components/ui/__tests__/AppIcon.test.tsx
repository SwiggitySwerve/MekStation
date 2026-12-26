import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { AppIcon } from '../AppIcon';
import { iconGlyphs } from '../iconGlyphs';
import { SvgIcon } from '../SvgIcon';

describe('application icon contract', () => {
  it('keeps a decorative icon out of its button accessible name', () => {
    render(
      <button type="button" aria-label="Save unit">
        <AppIcon name="save" size="toolbar" />
      </button>,
    );
    const button = screen.getByRole('button', { name: 'Save unit' });
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(button.querySelector('svg')).toHaveAttribute('focusable', 'false');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('gives a standalone informative icon an accessible name', () => {
    render(<AppIcon name="warning" label="Equipment requires attention" />);
    expect(
      screen.getByRole('img', { name: 'Equipment requires attention' }),
    ).not.toHaveAttribute('aria-hidden');
  });

  it('retains a legacy filled glyph without adding an unintended outline', () => {
    const { container } = render(
      <SvgIcon fill="currentColor" viewBox="0 0 20 20">
        <path d="M2 2h16v16H2Z" />
      </SvgIcon>,
    );
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('stroke', 'none');
    expect(svg).toHaveAttribute('viewBox', '0 0 20 20');
  });

  it('frames a map hex for Reset View, apart from the two rotation arrows', () => {
    const { container } = render(<AppIcon name="reset-view" />);
    const hex = container.querySelector('polygon');
    expect(hex?.getAttribute('points')?.trim().split(/\s+/)).toHaveLength(6);
    expect(container.querySelector('path')).toBeInTheDocument();
  });

  it('has one drawing per name, and every name is in the guide', () => {
    const guide = readFileSync(
      path.join(process.cwd(), 'src/components/ui/AppIcon.RULES.md'),
      'utf8',
    );
    const drawings = new Map<string, string>();
    for (const [name, glyph] of Object.entries(iconGlyphs)) {
      const drawing = renderToStaticMarkup(<>{glyph}</>);
      expect([name, drawings.get(drawing)]).toEqual([name, undefined]);
      drawings.set(drawing, name);
      const family = name.replace(/-(up|down|left|right)$/, '-*');
      expect(
        guide.includes(`\`${name}\``) || guide.includes(`\`${family}\``)
          ? 'listed'
          : name,
      ).toBe('listed');
    }
  });
});
