import { fireEvent, render, screen, within } from '@testing-library/react';

import type { DesignComparisonResult } from '@/pages-modules/compare/designCompareLoader';

import { DesignDiffView } from '@/pages-modules/compare/DesignDiffView';

type Ready = Extract<DesignComparisonResult, { status: 'ready' }>;

function ready(overrides: Partial<Ready> = {}): Ready {
  return {
    status: 'ready',
    design: {
      label: 'Atlas AS7-X',
      href: '/units/custom-1',
      raw: {},
      version: 1,
      currentVersion: 3,
      isCurrent: false,
    },
    base: {
      label: 'Atlas AS7-D',
      href: '/compendium/units/Atlas%20AS7-D',
      raw: {},
      ref: { kind: 'stock', id: 'Atlas AS7-D' },
      source: 'lineage',
    },
    lineage: {
      status: 'known',
      base: { kind: 'stock', id: 'Atlas AS7-D' },
    },
    diff: {
      stats: [
        { label: 'Tonnage', design: '100t', base: '100t', changed: false },
        { label: 'Jump MP', design: '2', base: null, changed: true },
      ],
      armor: [
        {
          location: 'CENTER_TORSO',
          design: { front: 50, rear: 11 },
          base: { front: 47, rear: 14 },
          delta: 0,
          changed: true,
        },
        {
          location: 'LEFT_LEG',
          design: { front: 41 },
          base: null,
          delta: 41,
          changed: true,
        },
        {
          location: 'HEAD',
          design: { front: 9 },
          base: { front: 9 },
          delta: 0,
          changed: false,
        },
      ],
      equipment: {
        recorded: true,
        added: [{ name: 'Jump Jet', location: 'LEFT_LEG', count: 2 }],
        removed: [{ name: 'Medium Laser', location: 'LEFT_ARM', count: 1 }],
        unchangedCount: 4,
      },
      warnings: [],
    },
    ...overrides,
  };
}

describe('DesignDiffView', () => {
  it('keeps the padding and the accent colour on a changed cell', () => {
    render(<DesignDiffView result={ready()} />);
    const row = screen.getByRole('row', { name: /Jump MP/ });
    const change = within(row).getAllByRole('cell').at(-1);
    expect(change).toHaveClass('sm:px-3', 'text-accent', 'font-semibold');
  });

  it('labels the base as the recorded original and links both sides', () => {
    render(<DesignDiffView result={ready()} />);
    expect(screen.getByText('Recorded Original')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Atlas AS7-X' })).toHaveAttribute(
      'href',
      '/units/custom-1',
    );
    expect(screen.getByRole('link', { name: 'Atlas AS7-D' })).toHaveAttribute(
      'href',
      '/compendium/units/Atlas%20AS7-D',
    );
    expect(screen.getByText('v1 · latest v3')).toBeInTheDocument();
  });

  it('calls a URL-chosen base a chosen base, not the original', () => {
    render(
      <DesignDiffView
        result={ready({ base: { ...ready().base, source: 'chosen' } })}
      />,
    );
    expect(screen.queryByText('Recorded Original')).not.toBeInTheDocument();
    expect(screen.getByText('Chosen Base')).toBeInTheDocument();
  });

  it('marks changed stats in text and shows missing values', () => {
    render(<DesignDiffView result={ready()} />);
    const stats = screen.getByRole('table', { name: 'Design statistics' });
    const jump = within(stats).getByRole('row', { name: /Jump MP/ });
    expect(within(jump).getByText('Not recorded')).toBeInTheDocument();
    expect(within(jump).getByText('Changed')).toBeInTheDocument();
    expect(within(stats).queryByRole('row', { name: /Tonnage/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
    const tonnage = within(stats).getByRole('row', { name: /Tonnage/ });
    expect(within(tonnage).queryByText('Changed')).not.toBeInTheDocument();
  });

  it('aligns numeric changes with armor and leaves incomparable changes blank', () => {
    const result = ready();
    render(
      <DesignDiffView
        result={{
          ...result,
          diff: {
            ...result.diff,
            stats: [
              ...result.diff.stats,
              {
                label: 'Total Armor',
                design: '300 pts',
                base: '304 pts',
                changed: true,
                delta: -4,
              },
            ],
          },
        }}
      />,
    );
    const stats = within(
      screen.getByRole('table', { name: 'Design statistics' }),
    );
    expect(
      stats.getByRole('columnheader', { name: 'Change' }),
    ).toBeInTheDocument();
    expect(
      within(stats.getByRole('row', { name: /Total Armor/ })).getAllByRole(
        'cell',
      )[2],
    ).toHaveTextContent('-4');
    expect(
      within(stats.getByRole('row', { name: /Jump MP/ })).getAllByRole(
        'cell',
      )[2],
    ).toBeEmptyDOMElement();
  });

  it('shows armor per location with front/rear and signed deltas', () => {
    render(<DesignDiffView result={ready()} />);
    const armor = screen.getByRole('table', { name: 'Armor by location' });
    const ct = within(armor).getByRole('row', { name: /Center Torso/ });
    const sides = within(ct).getAllByRole('cell');
    expect(sides[0]).toHaveTextContent('50 11 rear');
    expect(sides[1]).toHaveTextContent('47 14 rear');
    expect(within(ct).getByText('Redistributed')).toBeInTheDocument();
    const leg = within(armor).getByRole('row', { name: /Left Leg/ });
    expect(within(leg).getByText('+41')).toBeInTheDocument();
    expect(within(leg).getByText('No location')).toBeInTheDocument();
  });

  it('uses one reversible disclosure for unchanged stats and locations', () => {
    const { container } = render(<DesignDiffView result={ready()} />);
    expect(container.querySelector('.overflow-x-auto')).toBeNull();
    const row = (name: RegExp) => screen.queryByRole('row', { name });
    expect(row(/Head/)).toBeNull();
    expect(row(/Tonnage/)).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Show All' });
    fireEvent.click(toggle);
    expect(row(/Head/)).toBeInTheDocument();
    expect(row(/Tonnage/)).toBeInTheDocument();
    expect(toggle).toHaveAccessibleName('Changes Only');
    fireEvent.click(toggle);
    expect(row(/Head/)).toBeNull();
    expect(row(/Tonnage/)).toBeNull();
    expect(row(/Jump MP/)).toBeInTheDocument();
  });

  it('keeps identical designs informative without empty sections', () => {
    const result = ready();
    render(
      <DesignDiffView
        result={{
          ...result,
          diff: {
            ...result.diff,
            stats: result.diff.stats.filter((row) => !row.changed),
            armor: result.diff.armor.filter((row) => !row.changed),
            equipment: { ...result.diff.equipment, added: [], removed: [] },
          },
        }}
      />,
    );
    expect(screen.getByText('No changes')).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('None')).toBeNull();
    expect(screen.getByText('4 mounts unchanged')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
    expect(screen.getAllByRole('table')).toHaveLength(2);
  });

  it('lists added and removed equipment with counts', () => {
    render(<DesignDiffView result={ready()} />);
    const added = screen.getByRole('list', { name: 'Added equipment' });
    expect(within(added).getByText('2 × Jump Jet')).toBeInTheDocument();
    expect(within(added).getByText('Left Leg')).toBeInTheDocument();
    const removed = screen.getByRole('list', { name: 'Removed equipment' });
    expect(within(removed).getByText('1 × Medium Laser')).toBeInTheDocument();
    expect(screen.getByText('4 mounts unchanged')).toBeInTheDocument();
  });

  it('names saved location tags in words and marks rear-facing mounts', () => {
    const base = ready();
    render(
      <DesignDiffView
        result={{
          ...base,
          diff: {
            ...base.diff,
            armor: [
              {
                location: 'TURRET',
                design: { front: 30 },
                base: { front: 42 },
                delta: -12,
                changed: true,
              },
            ],
            equipment: {
              recorded: true,
              added: [
                { name: 'Medium Laser', location: 'CENTER_TORSO', count: 1 },
              ],
              removed: [
                {
                  name: 'Medium Laser',
                  location: 'CENTER_TORSO',
                  count: 1,
                  rear: true,
                },
              ],
              unchangedCount: 0,
            },
          },
        }}
      />,
    );
    const armor = screen.getByRole('table', { name: 'Armor by location' });
    expect(
      within(armor).getByRole('row', { name: /^Turret/ }),
    ).toBeInTheDocument();
    const added = screen.getByRole('list', { name: 'Added equipment' });
    expect(within(added).getByText('Center Torso')).toBeInTheDocument();
    const removed = screen.getByRole('list', { name: 'Removed equipment' });
    expect(
      within(removed).getByText('Center Torso (rear-facing)'),
    ).toBeInTheDocument();
  });

  it('says equipment is not comparable when a side has no list', () => {
    const base = ready();
    render(
      <DesignDiffView
        result={{
          ...base,
          diff: {
            ...base.diff,
            equipment: {
              recorded: false,
              added: [],
              removed: [],
              unchangedCount: 0,
            },
          },
        }}
      />,
    );
    expect(
      screen.getByText('Equipment list missing. Cannot compare mounts.'),
    ).toBeInTheDocument();
  });

  it('shows compatibility warnings as alerts', () => {
    const base = ready();
    render(
      <DesignDiffView
        result={{
          ...base,
          diff: { ...base.diff, warnings: ['Different types'] },
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Different types');
  });
});
