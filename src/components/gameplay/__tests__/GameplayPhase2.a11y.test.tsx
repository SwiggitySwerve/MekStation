import { render } from '@testing-library/react';
import React from 'react';

import { axe } from '@/__tests__/helpers/axe';
import { ScenarioGenerator } from '@/components/gameplay/ScenarioGenerator';

describe('Gameplay Phase 2 a11y', () => {
  it('has no axe violations for the scenario generator panel', async () => {
    const { container } = render(
      <ScenarioGenerator
        playerBV={6450}
        playerUnitCount={4}
        onGenerate={() => undefined}
      />,
    );

    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
