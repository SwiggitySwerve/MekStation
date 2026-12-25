/// <reference types="@testing-library/jest-dom" />
/**
 * Tests for Card Component
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import { Card, CardSection } from '@/components/ui/Card';

describe('Card', () => {
  describe('Base Card', () => {
    it('should render children', () => {
      render(<Card>Card Content</Card>);
      expect(screen.getByText('Card Content')).toBeInTheDocument();
    });

    it('should apply dark variant', () => {
      render(<Card variant="dark">Dark</Card>);
      const card = screen.getByText('Dark');
      expect(card).toHaveClass('bg-surface-base/30');
    });

    it('should apply custom className', () => {
      render(<Card className="custom-class">Custom</Card>);
      const card = screen.getByText('Custom');
      expect(card).toHaveClass('custom-class');
    });

    it('should handle onClick', () => {
      const handleClick = jest.fn();
      render(<Card onClick={handleClick}>Clickable</Card>);

      fireEvent.click(screen.getByText('Clickable'));
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it('should render as div by default', () => {
      render(<Card>Div Card</Card>);
      const card = screen.getByText('Div Card');
      expect(card.tagName).toBe('DIV');
    });

    it('should render as section when specified', () => {
      render(<Card as="section">Section Card</Card>);
      const card = screen.getByText('Section Card');
      expect(card.tagName).toBe('SECTION');
    });
  });

  describe('CardSection', () => {
    it('should render children', () => {
      render(
        <CardSection title="Title">
          <p>Section Content</p>
        </CardSection>,
      );
      expect(screen.getByText('Section Content')).toBeInTheDocument();
    });

    it('should apply cyan title color', () => {
      render(<CardSection title="Cyan Title" titleColor="cyan" />);
      expect(screen.getByText('Cyan Title')).toHaveClass('text-cyan-400');
    });

    it('should render icon', () => {
      render(
        <CardSection
          title="With Icon"
          icon={<span data-testid="icon">🔥</span>}
        />,
      );
      expect(screen.getByTestId('icon')).toBeInTheDocument();
    });

    it('should apply custom className', () => {
      render(<CardSection title="Custom" className="custom-section" />);
      const section = screen.getByText('Custom').parentElement;
      expect(section).toHaveClass('custom-section');
    });

    it('should render as card when asCard=true', () => {
      const { container } = render(
        <CardSection title="Card Section" asCard>
          <p>Content</p>
        </CardSection>,
      );
      // Should have card styling
      const card = container.querySelector('.bg-surface-base\\/50');
      expect(card).toBeInTheDocument();
    });

    it('should add margin below title when children present', () => {
      render(
        <CardSection title="Title With Content">
          <p>Content</p>
        </CardSection>,
      );
      expect(screen.getByText('Title With Content')).toHaveClass('mb-4');
    });

    it('should not add margin below title when no children', () => {
      render(<CardSection title="Title Without Content" />);
      expect(screen.getByText('Title Without Content')).not.toHaveClass('mb-4');
    });
  });
});
