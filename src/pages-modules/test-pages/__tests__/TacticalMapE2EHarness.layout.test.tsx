import { render, screen } from '@testing-library/react';

import TacticalMapE2EHarness from '@/pages-modules/test-pages/TacticalMapE2EHarness';

const mockRouter: { isReady: boolean; query: Record<string, string> } = {
  isReady: true,
  query: {},
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

const mockMapClassNames: (string | undefined)[] = [];
const mockMapProps: Record<string, unknown>[] = [];
jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: (props: { className?: string }) => {
    mockMapClassNames.push(props.className);
    mockMapProps.push(props);
    return null;
  },
}));

describe('TacticalMapE2EHarness tabletop-urban play view', () => {
  const lastMapProps = (query: Record<string, string>) => {
    mockMapProps.length = 0;
    mockRouter.query = query;
    render(<TacticalMapE2EHarness />);
    return mockMapProps[mockMapProps.length - 1];
  };

  it('starts in Tabletop with coordinates hidden and the same board', () => {
    const baseline = lastMapProps({ scenario: 'tabletop-urban' });
    const play = lastMapProps({ scenario: 'tabletop-urban', view: 'play' });

    expect(play.projectionMode).toBe('tabletop');
    expect(play.showCoordinates).toBe(false);
    const { projectionMode, showCoordinates, ...playRest } = play;
    const {
      projectionMode: baseProjection,
      showCoordinates: baseCoordinates,
      ...baseRest
    } = baseline;
    expect(baseProjection).toBeUndefined();
    expect(baseCoordinates).toBe(true);
    expect(projectionMode).not.toBe(baseProjection);
    expect(showCoordinates).not.toBe(baseCoordinates);
    expect(Object.keys(playRest).sort()).toEqual(Object.keys(baseRest).sort());
    for (const key of Object.keys(baseRest)) {
      expect(playRest[key]).toEqual(baseRest[key]);
    }
    expect(
      screen
        .getAllByTestId('tactical-map-e2e-frame')
        .map((frame) => frame.getAttribute('data-layout')),
    ).toEqual(['full-viewport', 'full-viewport']);
  });

  it.each<Record<string, string>>([
    {},
    { scenario: 'large-topdown-legibility', view: 'play' },
  ])('keeps the baseline view for query %p', (query) => {
    const props = lastMapProps(query);
    expect(props.projectionMode).toBeUndefined();
    expect(props.showCoordinates).toBe(true);
  });
});
