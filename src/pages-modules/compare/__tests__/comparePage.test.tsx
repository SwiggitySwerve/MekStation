/**
 * @spec openspec/specs/unit-comparison/spec.md
 */
import { render, screen } from '@testing-library/react';

import ComparePage from '@/pages/compare';

const router = {
  isReady: true,
  query: {} as Record<string, string | string[]>,
  push: jest.fn(() => Promise.resolve(true)),
};

jest.mock('next/router', () => ({ useRouter: () => router }));

jest.mock('@/pages-modules/compare/StockCompareView', () => ({
  MAX_STOCK_COMPARE: 4,
  StockCompareView: () => <input aria-label="Search units to compare" />,
}));

const designViewProps = jest.fn();
jest.mock('@/pages-modules/compare/DesignCompareView', () => ({
  DesignCompareView: (props: Record<string, unknown>) => {
    designViewProps(props);
    return <div data-testid="design-view" />;
  },
}));

beforeEach(() => {
  router.isReady = true;
  router.query = {};
  designViewProps.mockClear();
});

describe('ComparePage', () => {
  it('keeps the stock comparison at /compare', () => {
    render(<ComparePage />);
    expect(
      screen.getByRole('textbox', { name: 'Search units to compare' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('design-view')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stock Units' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens a deep-linked saved design comparison', () => {
    router.query = {
      design: 'custom-1',
      designVersion: '2',
      base: 'stock:Atlas AS7-D',
    };
    render(<ComparePage />);
    expect(screen.getByTestId('design-view')).toBeInTheDocument();
    expect(designViewProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        design: { id: 'custom-1', version: 2 },
        base: { kind: 'stock', id: 'Atlas AS7-D' },
      }),
    );
    expect(screen.getByRole('link', { name: 'Saved Design' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('passes a preselected stock base to the design picker', () => {
    router.query = {
      mode: 'design',
      base: 'stock:Ontos OHO-1',
      baseFamily: 'vehicles',
    };
    render(<ComparePage />);
    expect(designViewProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        design: null,
        base: { kind: 'stock', id: 'Ontos OHO-1', family: 'vehicles' },
      }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('routes design navigation through the router', () => {
    router.query = { mode: 'design' };
    render(<ComparePage />);
    const { calls } = designViewProps.mock;
    const { onNavigate } = calls[calls.length - 1]?.[0] as {
      onNavigate: (href: string) => void;
    };
    onNavigate('/compare?design=x');
    expect(router.push).toHaveBeenCalledWith('/compare?design=x');
  });

  it('explains a malformed link instead of guessing', () => {
    router.query = { design: 'custom-1', designVersion: 'latest' };
    render(<ComparePage />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '"designVersion" must be a saved version number',
    );
    expect(screen.queryByTestId('design-view')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('keeps the saved design mode compact with short mode labels', () => {
    router.query = { mode: 'design' };
    render(<ComparePage />);
    const modes = screen.getByRole('navigation', { name: 'Comparison mode' });
    const labels = Array.from(modes.querySelectorAll('a')).map(
      (link) => link.textContent,
    );
    expect(labels).toEqual(['Stock Units', 'Saved Design']);
    expect(screen.getByTestId('page-title')).toHaveTextContent(
      'Unit Comparison',
    );
    expect(
      screen.queryByText(/Compare a saved design/),
    ).not.toBeInTheDocument();
  });

  it('renders no mode until the router query is ready', () => {
    router.isReady = false;
    router.query = { design: 'custom-1' };
    render(<ComparePage />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('design-view')).not.toBeInTheDocument();
  });
});
