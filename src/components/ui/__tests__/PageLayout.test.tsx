/// <reference types="@testing-library/jest-dom" />
/**
 * Tests for PageLayout Components
 */

import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { PageLayout, PageError } from '@/components/ui/PageLayout';

// Mock next/link
jest.mock('next/link', () => {
  return function MockLink({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  };
});

describe('PageLayout Components', () => {
  describe('PageLayout', () => {
    it('should render title', () => {
      render(<PageLayout title="Test Page">Content</PageLayout>);
      expect(
        screen.getByRole('heading', { name: 'Test Page' }),
      ).toBeInTheDocument();
    });

    it('should render subtitle', () => {
      render(
        <PageLayout title="Test" subtitle="This is a subtitle">
          Content
        </PageLayout>,
      );
      expect(screen.getByText('This is a subtitle')).toBeInTheDocument();
    });

    it('should render children', () => {
      render(<PageLayout title="Test">Child Content</PageLayout>);
      expect(screen.getByText('Child Content')).toBeInTheDocument();
    });

    it('should apply narrow max width', () => {
      const { container } = render(
        <PageLayout title="Test" maxWidth="narrow">
          Content
        </PageLayout>,
      );
      expect(container.querySelector('.max-w-5xl')).toBeInTheDocument();
    });

    it('should render back link when provided as string', () => {
      render(
        <PageLayout title="Test" backLink="/previous" backLabel="Go Back">
          Content
        </PageLayout>,
      );
      const link = screen.getByRole('link', { name: /Go Back/i });
      expect(link).toHaveAttribute('href', '/previous');
    });

    it('should render back link when provided as object', () => {
      render(
        <PageLayout title="Test" backLink={{ href: '/home', label: 'Home' }}>
          Content
        </PageLayout>,
      );
      const link = screen.getByRole('link', { name: /Home/i });
      expect(link).toHaveAttribute('href', '/home');
    });

    it('should render back button when onBack provided', () => {
      const handleBack = jest.fn();
      render(
        <PageLayout title="Test" onBack={handleBack} backLabel="Cancel">
          Content
        </PageLayout>,
      );

      const button = screen.getByRole('button', { name: /Cancel/i });
      fireEvent.click(button);
      expect(handleBack).toHaveBeenCalledTimes(1);
    });

    it('should render header content', () => {
      render(
        <PageLayout
          title="Test"
          headerContent={<button data-testid="header-btn">Action</button>}
        >
          Content
        </PageLayout>,
      );
      expect(screen.getByTestId('header-btn')).toBeInTheDocument();
    });
  });

  describe('compact header', () => {
    const NAME =
      'Galatea Lancers — Seventh Independent Expeditionary Reconnaissance Company, Northern District';
    let phone = true;
    let words = 144;
    let resized: () => void = () => undefined;
    let widthChanged: () => void = () => undefined;

    beforeEach(() => {
      phone = true;
      words = 144;
      jest.spyOn(window, 'matchMedia').mockImplementation(
        (query) =>
          ({
            matches: phone,
            media: query,
            addEventListener: (_: string, listener: () => void) => {
              widthChanged = () =>
                (listener as (event: { matches: boolean }) => void)({
                  matches: phone,
                });
            },
            removeEventListener: () => undefined,
          }) as unknown as MediaQueryList,
      );
      // Two lines fit in the cut title. In full it is as tall as its words.
      jest
        .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
        .mockImplementation(() => words);
      jest
        .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockImplementation(function (this: HTMLElement) {
          return this.className.includes('line-clamp')
            ? Math.min(words, 72)
            : words;
        });
      jest.spyOn(global, 'ResizeObserver').mockImplementation((callback) => {
        const observer: ResizeObserver = {
          observe: () => undefined,
          unobserve: () => undefined,
          disconnect: () => undefined,
        };
        resized = () => callback([], observer);
        return observer;
      });
    });
    afterEach(() => jest.restoreAllMocks());

    const show = (title = NAME) =>
      render(
        <PageLayout title={title} compact>
          Content
        </PageLayout>,
      );
    const opener = () => screen.queryByRole('button', { name: NAME });

    it('opens a long title in full from the keyboard, and closes it again', async () => {
      show();
      const heading = screen.getByRole('heading', { level: 1, name: NAME });
      expect(heading).toHaveTextContent(NAME);
      expect(heading).toContainElement(opener());
      expect(opener()).toHaveAttribute('aria-expanded', 'false');
      await userEvent.tab();
      expect(opener()).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(opener()).toHaveAttribute('aria-expanded', 'true');
      expect(opener()).toHaveFocus();
      expect(screen.getByText(NAME)).not.toHaveClass('max-sm:line-clamp-2');
      // A late measurement finds nothing cut now, and the way back must stay.
      act(() => resized());
      await userEvent.keyboard(' ');
      expect(opener()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText(NAME)).toHaveClass('max-sm:line-clamp-2');
    });

    /** The type classes of a title, which a button does not take over. */
    const typeOf = (element: HTMLElement) =>
      [...element.classList]
        .filter((name) => /(^|:)text-(page|section|card|sm|xs)$/.test(name))
        .sort();

    it('keeps the type and the left edge of the title on its button', () => {
      show();
      const heading = screen.getByRole('heading', { name: NAME });
      expect(typeOf(heading)).toEqual(['max-xl:text-section', 'text-page']);
      expect(typeOf(opener()!)).toEqual(typeOf(heading));
      expect(opener()).toHaveClass('p-0');
    });

    it('keeps the page size for a title of ordinary length, also when it is cut', () => {
      const name = 'Seventh Reconnaissance Company of Galatea';
      expect(name.length).toBeGreaterThan(40);
      const ordinary = name.slice(0, 40);
      show(ordinary);
      const heading = screen.getByRole('heading', { level: 1 });
      expect(typeOf(heading)).toEqual(['text-page']);
      expect(typeOf(screen.getByRole('button', { name: ordinary }))).toEqual([
        'text-page',
      ]);
      show(name);
      expect(typeOf(screen.getByRole('heading', { name }))).toContain(
        'max-xl:text-section',
      );
    });

    it('is a plain heading while the whole title shows', () => {
      words = 72;
      show();
      expect(opener()).toBeNull();
      // A turned phone or a late font can change what fits.
      words = 108;
      act(() => resized());
      expect(opener()).toBeInTheDocument();
    });

    it('never cuts a title above phone width', () => {
      show();
      phone = false;
      act(() => widthChanged());
      expect(opener()).toBeNull();
      expect(screen.getByRole('heading', { name: NAME })).toBeInTheDocument();
    });

    it('starts the next title closed', async () => {
      const ui = show();
      await userEvent.click(opener()!);
      ui.rerender(
        <PageLayout title={`${NAME} Two`} compact>
          Content
        </PageLayout>,
      );
      expect(
        screen.getByRole('button', { name: `${NAME} Two` }),
      ).toHaveAttribute('aria-expanded', 'false');
    });

    it('leaves the title of every other page alone', () => {
      render(<PageLayout title={NAME}>Content</PageLayout>);
      const heading = screen.getByRole('heading', { name: NAME });
      expect(heading.childElementCount).toBe(0);
      expect(typeOf(heading)).toEqual(['text-page']);
      expect(heading.parentElement).toHaveAttribute('class', 'min-w-0');
      expect(heading.parentElement?.parentElement).toHaveAttribute(
        'class',
        'flex flex-wrap items-start justify-between gap-4',
      );
    });
  });

  describe('PageError', () => {
    it('should render default error title', () => {
      render(<PageError message="Something went wrong" />);
      expect(screen.getByText('Error')).toBeInTheDocument();
    });

    it('should render custom error title', () => {
      render(<PageError title="Not Found" message="Page not found" />);
      expect(
        screen.getByRole('heading', { level: 1, name: 'Not Found' }),
      ).toBeInTheDocument();
    });

    it('should render back link when provided', () => {
      render(<PageError message="Error" backLink="/" backLabel="Go Home" />);
      const link = screen.getByRole('link', { name: 'Go Home' });
      expect(link).toHaveAttribute('href', '/');
    });

    it('should not render back link when not provided', () => {
      render(<PageError message="Error" />);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('should use default back label', () => {
      render(<PageError message="Error" backLink="/" />);
      expect(screen.getByRole('link', { name: 'Go Back' })).toBeInTheDocument();
    });

    it('announces the error', () => {
      render(<PageError message="Unit not found" />);
      expect(screen.getByRole('alert')).toHaveTextContent('Unit not found');
    });
  });
});
