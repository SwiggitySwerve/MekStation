import { render } from '@testing-library/react';
import React from 'react';

import { RollText } from '@/components/gameplay/RollText';

const readings = (root: HTMLElement) =>
  [...root.querySelectorAll('[title^=Roll], [title=Damage]')].map(
    (node) =>
      `${node.getAttribute('title')} ${node.querySelector('b')?.textContent}`,
  );

describe('RollText', () => {
  it.each([
    ['Missed LCT-1V (rolled 5, needed 8+)', ['Rolled 5', 'Roll Needed 8+']],
    ['Medium Laser rolled 9 against 7', ['Rolled 9', 'Roll Needed 7']],
    ['Kick needs 6+ for 10 damage', ['Roll Needed 6+']],
    ['TN 6 · 10 dmg', ['Roll Needed 6', 'Damage 10']],
    ['Kicked for 5 damage [rear arc]', []],
    ['Walked 4 hexes', []],
  ])('shows the rolls of "%s" as icons and keeps its words', (text, shown) => {
    const { container } = render(<RollText text={text} />);
    expect(readings(container)).toEqual(shown);
    expect(container.querySelectorAll('svg')).toHaveLength(shown.length);
    expect(container.textContent).toBe(text);
  });
});
