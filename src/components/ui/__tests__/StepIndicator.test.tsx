import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { StepIndicator } from '../StepIndicator';

const STEPS = ['Basic Info', 'Type', 'Preset', 'Roster', 'Review'];

describe('StepIndicator', () => {
  const scrollIntoView = jest.fn();
  const originalScrollIntoView = Element.prototype.scrollIntoView;

  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    scrollIntoView.mockClear();
  });

  it('keeps the first current step visible in its own horizontal scroller', () => {
    render(
      <StepIndicator steps={STEPS} current={0} data-testid="step-indicator" />,
    );

    const stepper = screen.getByTestId('step-indicator');
    const currentStep = stepper.querySelector('[aria-current="step"]');

    expect(stepper).toHaveClass('overflow-x-auto');
    expect(stepper.firstElementChild).toHaveClass('w-max');
    // It starts at the edge of the page, under the title.
    expect(stepper.firstElementChild).not.toHaveClass('mx-auto');
    expect(currentStep).toHaveTextContent('1');
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'center',
    });
  });

  it('names only the current step on a phone, the others for screen readers', () => {
    render(<StepIndicator steps={STEPS} current={1} />);

    expect(screen.getByText('Type')).not.toHaveClass('max-sm:sr-only');
    for (const step of ['Basic Info', 'Preset', 'Roster', 'Review'])
      expect(screen.getByText(step)).toHaveClass('max-sm:sr-only');
  });

  it('recovers a later current step without changing the current-step contract', () => {
    render(<StepIndicator steps={STEPS} current={3} />);

    const currentStep = document.querySelector('[aria-current="step"]');

    expect(currentStep).toHaveTextContent('4');
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'center',
    });
  });

  it('counts the steps in a line for a phone', () => {
    render(<StepIndicator steps={STEPS} current={2} />);

    expect(screen.getByText('Step 3 of 5')).toHaveClass('sm:hidden');
  });

  it('counts nothing when no step is current', () => {
    render(<StepIndicator steps={STEPS} current={-1} />);

    expect(screen.queryByText(/^Step \d/)).not.toBeInTheDocument();
  });
});
