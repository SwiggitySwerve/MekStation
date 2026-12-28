/**
 * Tests for SkeletonLoader components
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  SkeletonInput,
  SkeletonSelect,
  SkeletonText,
  SkeletonFormSection,
} from '@/components/common/SkeletonLoader';

describe.each([
  ['SkeletonInput', SkeletonInput, 'w-full', 'w-32', 'custom-class'],
  ['SkeletonSelect', SkeletonSelect, 'w-full', 'w-48', 'my-select'],
  ['SkeletonText', SkeletonText, 'w-16', 'w-24', 'text-skeleton'],
])('%s', (_name, Skeleton, defaultWidth, width, className) => {
  it('should render with default props', () => {
    const { container } = render(<Skeleton />);

    const skeleton = container.firstChild as HTMLElement;
    expect(skeleton).toHaveClass(defaultWidth);
    expect(skeleton).toHaveClass('animate-pulse');
  });

  it('should apply custom width', () => {
    const { container } = render(<Skeleton width={width} />);

    const skeleton = container.firstChild as HTMLElement;
    expect(skeleton).toHaveClass(width);
  });

  it('should apply custom className', () => {
    const { container } = render(<Skeleton className={className} />);

    const skeleton = container.firstChild as HTMLElement;
    expect(skeleton).toHaveClass(className);
  });
});

describe('SkeletonFormSection', () => {
  it('should render title', () => {
    render(
      <SkeletonFormSection title="Form Section">
        <div>Content</div>
      </SkeletonFormSection>,
    );

    expect(screen.getByText('Form Section')).toBeInTheDocument();
  });

  it('should render children', () => {
    render(
      <SkeletonFormSection title="Test">
        <div data-testid="child">Child content</div>
      </SkeletonFormSection>,
    );

    expect(screen.getByTestId('child')).toBeInTheDocument();
    expect(screen.getByText('Child content')).toBeInTheDocument();
  });

  it('should apply custom className', () => {
    const { container } = render(
      <SkeletonFormSection title="Test" className="custom-section">
        <div>Content</div>
      </SkeletonFormSection>,
    );

    const section = container.firstChild as HTMLElement;
    expect(section).toHaveClass('custom-section');
  });
});
