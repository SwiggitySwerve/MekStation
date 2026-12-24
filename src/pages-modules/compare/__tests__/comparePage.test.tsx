import { fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server.node';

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
  it('hydrates the static shell when the browser already knows the stock route', () => {
    router.isReady = false;
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(<ComparePage />);
    router.isReady = true;
    const onRecoverableError = jest.fn();
    render(<ComparePage />, { container, hydrate: true, onRecoverableError });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(
      screen.getByRole('textbox', { name: 'Search units to compare' }),
    ).toBeInTheDocument();
  });

  it('keeps the stock comparison at /compare', () => {
    render(<ComparePage />);
    expect(
      screen.getByRole('textbox', { name: 'Search units to compare' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('design-view')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Stock Units' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('opens a deep-linked saved design comparison', async () => {
    router.query = {
      design: 'custom-1',
      designVersion: '2',
      base: 'stock:Atlas AS7-D',
    };
    render(<ComparePage />);
    expect(await screen.findByTestId('design-view')).toBeInTheDocument();
    expect(designViewProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        design: { id: 'custom-1', version: 2 },
        base: { kind: 'stock', id: 'Atlas AS7-D' },
      }),
    );
    expect(screen.getByRole('tab', { name: 'Saved Design' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('passes a preselected stock base to the design picker', async () => {
    router.query = {
      mode: 'design',
      base: 'stock:Ontos OHO-1',
      baseFamily: 'vehicles',
    };
    render(<ComparePage />);
    await screen.findByTestId('design-view');
    expect(designViewProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        design: null,
        base: { kind: 'stock', id: 'Ontos OHO-1', family: 'vehicles' },
      }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('routes design navigation through the router', async () => {
    router.query = { mode: 'design' };
    render(<ComparePage />);
    await screen.findByTestId('design-view');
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
    const modes = screen.getByRole('tablist', { name: 'Comparison mode' });
    const tabs = within(modes).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Stock Units',
      'Saved Design',
    ]);
    fireEvent.click(tabs[0]);
    expect(router.push).toHaveBeenCalledWith('/compare');
    expect(screen.getByTestId('page-title')).toHaveTextContent(
      'Unit Comparison',
    );
    expect(
      screen.queryByText(/Compare a saved design/),
    ).not.toBeInTheDocument();
  });

  it('waits for the saved design query without showing stock controls', async () => {
    router.isReady = false;
    const { rerender } = render(<ComparePage />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('design-view')).not.toBeInTheDocument();
    router.query = { design: 'custom-1' };
    router.isReady = true;
    rerender(<ComparePage />);
    expect(await screen.findByTestId('design-view')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
