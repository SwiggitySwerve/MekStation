import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  GlobalStatusBar,
  StatusBarStats,
} from '@/components/customizer/shared/GlobalStatusBar';

describe('GlobalStatusBar', () => {
  const createStats = (
    overrides?: Partial<StatusBarStats>,
  ): StatusBarStats => ({
    weightUsed: 50,
    weightMax: 100,
    weightRemaining: 50,
    slotsUsed: 40,
    slotsTotal: 78,
    heatGenerated: 20,
    heatDissipation: 30,
    ...overrides,
  });

  it('should display weight information', () => {
    const stats = createStats();
    render(<GlobalStatusBar stats={stats} />);

    expect(screen.getByText(/Weight:/)).toBeInTheDocument();
    expect(screen.getByText(/50.0 \/ 100.0 t/)).toBeInTheDocument();
    expect(screen.getByText(/\+50.0 t rem/)).toBeInTheDocument();
  });

  it('should display slot information', () => {
    const stats = createStats();
    render(<GlobalStatusBar stats={stats} />);

    expect(screen.getByText(/Free Slots:/)).toBeInTheDocument();
    expect(screen.getByText(/40 \/ 78/)).toBeInTheDocument();
  });

  it('should display heat information', () => {
    const stats = createStats();
    render(<GlobalStatusBar stats={stats} />);

    expect(screen.getByText(/Heat:/)).toBeInTheDocument();
    expect(screen.getByText(/20 \/ 30/)).toBeInTheDocument();
  });

  it('should highlight overweight status', () => {
    const stats = createStats({
      weightUsed: 110,
      weightRemaining: -10,
    });
    render(<GlobalStatusBar stats={stats} />);

    const weightText = screen.getByText(/110.0 \/ 100.0 t/);
    expect(weightText).toHaveClass('text-red-400');

    expect(
      document.querySelector('[data-icon-name="warning"]'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Over Weight/)).toBeInTheDocument();
  });

  it('should highlight over slots status', () => {
    const stats = createStats({
      slotsUsed: 80,
      slotsTotal: 78,
    });
    render(<GlobalStatusBar stats={stats} />);

    const slotsText = screen.getByText(/80 \/ 78/);
    expect(slotsText).toHaveClass('text-red-400');

    expect(screen.getByText(/over by 2/)).toBeInTheDocument();
    expect(screen.getByText(/Over Slots/)).toBeInTheDocument();
  });

  it('should highlight over heat status', () => {
    const stats = createStats({
      heatGenerated: 35,
      heatDissipation: 30,
    });
    render(<GlobalStatusBar stats={stats} />);

    const heatText = screen.getByText(/35 \/ 30/);
    expect(heatText).toHaveClass('text-warning');

    expect(screen.getByText(/\+5 buildup/)).toBeInTheDocument();
  });

  it('should show both warnings when over weight and slots', () => {
    const stats = createStats({
      weightUsed: 110,
      weightRemaining: -10,
      slotsUsed: 80,
      slotsTotal: 78,
    });
    render(<GlobalStatusBar stats={stats} />);

    expect(screen.getByText(/Over Weight/)).toBeInTheDocument();
    expect(screen.getByText(/Over Slots/)).toBeInTheDocument();
  });

  it('should apply custom className', () => {
    const stats = createStats();
    const { container } = render(
      <GlobalStatusBar stats={stats} className="custom-class" />,
    );

    const statusBar = container.firstChild;
    expect(statusBar).toHaveClass('custom-class');
  });

  it('shows Unavailable instead of 0 when heat is unavailable', () => {
    const stats = createStats({
      heatGenerated: undefined,
      heatDissipation: 10,
    });
    render(<GlobalStatusBar stats={stats} />);

    expect(screen.getByText(/Unavailable \/ 10/)).toBeInTheDocument();
    expect(screen.getByText(/Unavailable \/ 10/)).toHaveClass('text-warning');
    expect(screen.queryByText(/buildup/)).not.toBeInTheDocument();
  });

  it('ignores sub-0.01 t drift and avoids -0.0, while flagging 0.01 t overage', () => {
    const { rerender } = render(
      <GlobalStatusBar
        stats={createStats({
          weightUsed: 100.004,
          weightMax: 100,
          weightRemaining: -0.004,
        })}
      />,
    );
    expect(screen.getByText(/100\.0 \/ 100\.0 t/)).not.toHaveClass(
      'text-red-400',
    );
    expect(screen.getByText(/\+0\.0 t rem/)).toHaveClass('text-green-400');
    expect(screen.queryByText(/-0\.0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Over Weight/)).not.toBeInTheDocument();

    rerender(
      <GlobalStatusBar
        stats={createStats({
          weightUsed: 100.005,
          weightMax: 100,
          weightRemaining: -0.005,
        })}
      />,
    );
    expect(screen.getByText(/100\.01 \/ 100\.0 t/)).toHaveClass('text-red-400');
    expect(screen.getByText(/\(-0\.01 t rem\)/)).toHaveClass('text-red-400');
    expect(screen.getByText(/Over Weight/)).toBeInTheDocument();

    rerender(
      <GlobalStatusBar
        stats={createStats({
          weightUsed: 99.99,
          weightMax: 100,
          weightRemaining: 0.01,
        })}
      />,
    );
    expect(screen.getByText(/99\.99 \/ 100\.0 t/)).not.toHaveClass(
      'text-red-400',
    );
    expect(screen.getByText(/\+0\.01 t rem/)).toHaveClass('text-green-400');
  });

  it('derives remaining from weightMax and weightUsed to prevent contradictory or stale readouts', () => {
    const { rerender } = render(
      <GlobalStatusBar
        stats={createStats({
          weightMax: 50,
          weightUsed: 49.995,
          weightRemaining: 50 - 49.995,
        })}
      />,
    );
    expect(screen.getByText(/50\.0 \/ 50\.0 t/)).not.toHaveClass(
      'text-red-400',
    );
    expect(screen.getByText(/\+0\.0 t rem/)).toHaveClass('text-green-400');
    expect(screen.queryByText(/\+0\.01 t rem/)).not.toBeInTheDocument();

    rerender(
      <GlobalStatusBar
        stats={createStats({
          weightMax: 50,
          weightUsed: 52,
          weightRemaining: 10, // stale positive value
        })}
      />,
    );
    expect(screen.getByText(/52\.0 \/ 50\.0 t/)).toHaveClass('text-red-400');
    expect(screen.getByText(/\(-2\.0 t rem\)/)).toHaveClass('text-red-400');
    expect(screen.getByText(/Over Weight/)).toBeInTheDocument();
  });

  it('fails closed on non-finite weights without green styling or fabricated clean numbers', () => {
    const { rerender } = render(
      <GlobalStatusBar
        stats={createStats({
          weightUsed: Number.NaN,
          weightMax: 50,
          weightRemaining: Number.NaN,
        })}
      />,
    );
    const weightReadout = screen.getByText(/— \/ 50\.0 t/);
    expect(weightReadout).toHaveClass('text-red-400');
    const remBadge = screen.getByText(/\(— rem\)/);
    expect(remBadge).toHaveClass('text-red-400');
    expect(remBadge).not.toHaveClass('text-green-400');
    expect(screen.queryByText(/\+— rem/)).not.toBeInTheDocument();
    expect(screen.getByText(/Weight Unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/Over Weight/)).not.toBeInTheDocument();

    rerender(
      <GlobalStatusBar
        stats={createStats({
          weightUsed: 25,
          weightMax: Number.POSITIVE_INFINITY,
          weightRemaining: Number.POSITIVE_INFINITY,
        })}
      />,
    );
    expect(screen.getByText(/25\.0 \/ —/)).toHaveClass('text-red-400');
    expect(screen.getByText(/\(— rem\)/)).toHaveClass('text-red-400');
    expect(screen.getByText(/Weight Unavailable/)).toBeInTheDocument();
  });
});
