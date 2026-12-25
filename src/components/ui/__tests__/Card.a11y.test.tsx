import { render } from '@testing-library/react';
/**
 * Card a11y tests.
 *
 * Card is used everywhere in the UI; this validates that it and the
 * `CardSection` heading wrapper render axe-clean. The variants change
 * classes only.
 */
import React from 'react';

import { axe } from '@/__tests__/helpers/axe';
import { Card, CardSection } from '@/components/ui/Card';

describe('Card a11y', () => {
  it('has no axe violations', async () => {
    const { container } = render(
      <Card accentColor="amber">
        <h2>Reactor Status</h2>
        <p>Heat sinks online.</p>
      </Card>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('renders as <section> with no violations', async () => {
    const { container } = render(
      <Card as="section">
        <h2>Loadout</h2>
        <p>Configuration locked.</p>
      </Card>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});

describe('CardSection a11y', () => {
  it('inline variant has no violations', async () => {
    const { container } = render(
      <CardSection title="Equipment" titleColor="amber">
        <ul>
          <li>Medium Laser</li>
          <li>SRM 6</li>
        </ul>
      </CardSection>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('asCard variant has no violations', async () => {
    const { container } = render(
      <CardSection title="Pilot" asCard>
        <p>Trained at Sun Tzu.</p>
      </CardSection>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('title-only (no children) has no violations', async () => {
    const { container } = render(<CardSection title="Section header" />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
