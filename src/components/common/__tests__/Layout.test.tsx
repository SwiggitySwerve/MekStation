/**
 * Tests for Layout component
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import Layout from '@/components/common/Layout';

// Mock Next.js Head component
jest.mock('next/head', () => {
  return {
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => {
      return <>{children}</>;
    },
  };
});

describe('Layout', () => {
  describe('Rendering', () => {
    it('should render children content', () => {
      render(
        <Layout>
          <div data-testid="content">Main content</div>
        </Layout>,
      );

      expect(screen.getByTestId('content')).toBeInTheDocument();
      expect(screen.getByText('Main content')).toBeInTheDocument();
    });

    describe('Route document titles', () => {
      // React hoists <title> into document.head, outside the container.
      const titleOf = (): string => document.title;

      it.each([
        ['/', 'Dashboard | MekStation'],
        ['/onboarding', 'Onboarding | MekStation'],
        ['/gameplay', 'Gameplay | MekStation'],
        ['/gameplay/campaigns', 'Campaigns | MekStation'],
        ['/customizer/[[...slug]]', 'Customizer | MekStation'],
        ['/compendium', 'Compendium | MekStation'],
        ['/compendium/units/[id]', 'Unit | MekStation'],
      ])('names the %s route', (pathname, expected) => {
        render(
          <Layout pathname={pathname}>
            <div>Content</div>
          </Layout>,
        );

        expect(titleOf()).toBe(expected);
      });

      it('inherits the nearest labelled parent for nested routes', () => {
        render(
          <Layout pathname="/gameplay/campaigns/[id]/missions/[missionId]/launch">
            <div>Content</div>
          </Layout>,
        );

        expect(titleOf()).toBe('Campaign | MekStation');
      });

      it('falls back to the app name for unlabelled routes', () => {
        render(
          <Layout pathname="/e2e/tactical-map">
            <div>Content</div>
          </Layout>,
        );

        expect(titleOf()).toBe('MekStation');
      });

      it('keeps an explicit title over the route label', () => {
        render(
          <Layout pathname="/gameplay" title="Custom | MekStation">
            <div>Content</div>
          </Layout>,
        );

        expect(titleOf()).toBe('Custom | MekStation');
      });
    });

    it('should have main element', () => {
      render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      expect(screen.getByRole('main')).toBeInTheDocument();
    });
  });

  describe('Top Bar', () => {
    it('should render top bar component when provided', () => {
      render(
        <Layout topBarComponent={<div data-testid="topbar">Top Bar</div>}>
          <div>Content</div>
        </Layout>,
      );

      expect(screen.getByTestId('topbar')).toBeInTheDocument();
    });

    it('should not render top bar when not provided', () => {
      render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      expect(screen.queryByTestId('topbar')).not.toBeInTheDocument();
    });
  });

  describe('Secondary Sidebar', () => {
    it('should render secondary sidebar when provided', () => {
      render(
        <Layout secondarySidebar={<div data-testid="secondary">Secondary</div>}>
          <div>Content</div>
        </Layout>,
      );

      expect(screen.getByTestId('secondary')).toBeInTheDocument();
    });

    it('should not render secondary sidebar when not provided', () => {
      render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      // No aside element for secondary sidebar
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });

    it('should render both top bar and secondary sidebar when provided', () => {
      render(
        <Layout
          topBarComponent={<div data-testid="topbar">Top Bar</div>}
          secondarySidebar={
            <div data-testid="secondary-sidebar">Secondary</div>
          }
        >
          <div>Content</div>
        </Layout>,
      );

      expect(screen.getByTestId('topbar')).toBeInTheDocument();
      expect(screen.getByTestId('secondary-sidebar')).toBeInTheDocument();
    });
  });

  describe('Styling', () => {
    it('should have dark mode classes', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const rootDiv = container.querySelector('.bg-surface-deep');
      expect(rootDiv).toBeInTheDocument();
    });

    it('should have full screen height', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const rootDiv = container.querySelector('.h-screen');
      expect(rootDiv).toBeInTheDocument();
    });

    it('should have overflow hidden on root', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const rootDiv = container.querySelector('.overflow-hidden');
      expect(rootDiv).toBeInTheDocument();
    });

    it('should have vertical flex layout', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const flexColDiv = container.querySelector('.flex-col');
      expect(flexColDiv).toBeInTheDocument();
    });
  });

  describe('Print styles', () => {
    it('should hide secondary sidebar in print', () => {
      const { container } = render(
        <Layout secondarySidebar={<div>Secondary</div>}>
          <div>Content</div>
        </Layout>,
      );

      const printHiddenElements = container.querySelectorAll('.print\\:hidden');
      expect(printHiddenElements.length).toBeGreaterThan(0);
    });
  });

  describe('Responsive behavior', () => {
    it('allows native page magnification while preserving the safe-area viewport', () => {
      const { container } = render(
        <Layout>
          <div>Reader</div>
        </Layout>,
      );
      const viewport =
        container.querySelector('meta[name="viewport"]') ??
        document.querySelector('meta[name="viewport"]');
      expect(viewport).toHaveAttribute(
        'content',
        'width=device-width, initial-scale=1, viewport-fit=cover',
      );
    });

    it('should reserve mobile scroll space for focused content above the bottom navigation', () => {
      render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      expect(screen.getByRole('main')).toHaveClass(
        'scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))]',
        'md:scroll-pb-0',
      );
    });

    it('holds hidden text of a long page, so the document does not scroll past it', () => {
      render(
        <Layout>
          <span className="sr-only">Employer: </span>
        </Layout>,
      );

      // sr-only text is placed absolutely: its scroller must be positioned.
      expect(screen.getByRole('main')).toHaveClass('relative', 'overflow-auto');
    });

    it('should have flex layout', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const flexElements = container.querySelectorAll('.flex');
      expect(flexElements.length).toBeGreaterThan(0);
    });

    it('should have flex-1 on content area', () => {
      const { container } = render(
        <Layout>
          <div>Content</div>
        </Layout>,
      );

      const flexOneElements = container.querySelectorAll('.flex-1');
      expect(flexOneElements.length).toBeGreaterThan(0);
    });
  });
});
