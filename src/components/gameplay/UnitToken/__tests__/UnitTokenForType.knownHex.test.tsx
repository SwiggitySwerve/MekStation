/**
 * A token is drawn only at the hex the viewer may know it by
 * (`viewerKnownTokenPosition`). A contact with no known hex draws nothing,
 * never its live `position`.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import * as H from './UnitTokenForType.test-helpers';

const { React, TokenUnitType, UnitTokenForType, makeToken, renderInSvg } = H;

const LIVE = { q: 3, r: -1 };
const RECORDED = { q: 1, r: 0 };

describe('UnitTokenForType known hex', () => {
  const noop = jest.fn();

  function draw(overrides: Partial<H.IUnitToken>) {
    return renderInSvg(
      <UnitTokenForType
        token={makeToken({
          unitType: TokenUnitType.Mech,
          position: LIVE,
          ...overrides,
        })}
        onClick={noop}
      />,
    ).container;
  }

  it('draws a visible unit at its live hex', () => {
    const container = draw({ fogStatus: 'visible' });
    expect(
      container.querySelector('[data-testid="unit-token-unit-1"]'),
    ).toHaveAttribute('data-token-map-position', '3,-1');
  });

  it('draws a last-known contact at its recorded hex', () => {
    const container = draw({
      fogStatus: 'lastKnown',
      lastKnownPosition: RECORDED,
    });
    const wrapper = container.querySelector(
      '[data-testid="unit-token-unit-1"]',
    );
    expect(wrapper).toHaveAttribute('data-token-map-position', '1,0');
    expect(wrapper).not.toHaveAttribute('data-token-source-position');
  });

  it.each([
    ['last-known with no recorded hex', { fogStatus: 'lastKnown' as const }],
    ['hidden', { fogStatus: 'hidden' as const }],
    [
      'hidden with a recorded hex',
      { fogStatus: 'hidden' as const, lastKnownPosition: RECORDED },
    ],
  ])('draws nothing for a %s contact', (_label, overrides) => {
    const container = draw(overrides);
    expect(container.querySelector('svg')?.childElementCount).toBe(0);
    expect(container.innerHTML).not.toContain('3,-1');
  });
});
