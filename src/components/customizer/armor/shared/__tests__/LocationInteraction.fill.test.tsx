import { render } from '@testing-library/react';
import React from 'react';

import { CleanTechLocationContent } from '../LocationInteraction';

it('fills a shaped torso front above the rear section, not under it', () => {
  const pos = {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    path: 'M0 0H100V100H0Z',
  };
  const { container } = render(
    <svg>
      <CleanTechLocationContent
        pos={pos}
        data={{ current: 8, maximum: 32, rear: 4 }}
        showRear
        label="CT"
        isSelected={false}
        isHovered={false}
      />
    </svg>,
  );
  const fill = container.querySelector('[data-armor-fill="CT-front"]');
  const clipId = String(fill?.getAttribute('clip-path')).slice(5, -1);
  const clip = document.getElementById(clipId)?.querySelector('rect');
  const bottom =
    Number(clip?.getAttribute('y')) + Number(clip?.getAttribute('height'));

  // The rear section starts at 67 of 100 and is painted over what lies there.
  expect(bottom).toBe(65);
  expect(Number(clip?.getAttribute('height'))).toBeCloseTo((65 * 8) / 24);
});
