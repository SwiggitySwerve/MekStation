import { describe, expect, it } from '@jest/globals';

import {
  ALL_VARIANTS,
  ARMOR_DATA_PARTIAL,
  makeProps,
  renderInSvg,
} from './VariantLocationRenderer.test-helpers';

describe('VariantLocationRenderer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // Validation display (selected / hovered states)
  // =========================================================================

  describe('validation display (selected and hovered states)', () => {
    it.each(ALL_VARIANTS)(
      '%s variant renders differently when selected',
      (variant) => {
        const baseProps = makeProps({ variant, isSelected: false });
        const selectedProps = makeProps({ variant, isSelected: true });

        const { container: baseContainer } = renderInSvg(baseProps);
        const { container: selectedContainer } = renderInSvg(selectedProps);

        expect(selectedContainer.innerHTML).not.toEqual(
          baseContainer.innerHTML,
        );
      },
    );

    it.each(ALL_VARIANTS)(
      '%s variant renders differently when hovered',
      (variant) => {
        const baseProps = makeProps({ variant, isHovered: false });
        const hoveredProps = makeProps({ variant, isHovered: true });

        const { container: baseContainer } = renderInSvg(baseProps);
        const { container: hoveredContainer } = renderInSvg(hoveredProps);

        expect(hoveredContainer.innerHTML).not.toEqual(baseContainer.innerHTML);
      },
    );

    it('clean-tech uses path element when pos.path is provided', () => {
      const props = makeProps({
        variant: 'clean-tech',
        pos: {
          x: 50,
          y: 50,
          width: 80,
          height: 120,
          path: 'M 50 50 L 130 50 L 130 170 L 50 170 Z',
        },
        showRear: false,
      });
      const { container } = renderInSvg(props);
      const paths = container.querySelectorAll('path');
      expect(paths.length).toBeGreaterThan(0);
    });

    it('clean-tech uses rect element when no pos.path', () => {
      const props = makeProps({
        variant: 'clean-tech',
        pos: { x: 50, y: 50, width: 80, height: 120 },
        showRear: false,
      });
      const { container } = renderInSvg(props);
      expect(container.querySelector('[data-armor-fill]')?.tagName).toBe(
        'rect',
      );
    });

    it('tactical-hud does not show corner brackets when not hovered', () => {
      const hoveredProps = makeProps({
        variant: 'tactical-hud',
        isHovered: true,
        showRear: false,
      });
      const notHoveredProps = makeProps({
        variant: 'tactical-hud',
        isHovered: false,
        showRear: false,
      });
      const { container: hoveredContainer } = renderInSvg(hoveredProps);
      const { container: notHoveredContainer } = renderInSvg(notHoveredProps);

      const hoveredPaths = hoveredContainer.querySelectorAll('path');
      const notHoveredPaths = notHoveredContainer.querySelectorAll('path');
      expect(hoveredPaths.length).toBeGreaterThanOrEqual(4);
      expect(hoveredPaths.length).toBeGreaterThan(notHoveredPaths.length);
    });

    it('neon-operator renders progress rings', () => {
      const props = makeProps({
        variant: 'neon-operator',
        data: ARMOR_DATA_PARTIAL,
        showRear: false,
      });
      const { container } = renderInSvg(props);
      const circles = container.querySelectorAll('circle');
      expect(circles.length).toBeGreaterThan(0);
    });

    it.each([
      ['Quad', { x: 65, y: 0, width: 70, height: 45 }],
      ['Tripod', { x: 120, y: 0, width: 60, height: 50 }],
    ])(
      'premium-material keeps the %s head label clear of its number',
      (_, pos) => {
        const { container } = renderInSvg(
          makeProps({
            variant: 'premium-material',
            label: 'HD',
            pos,
            data: { current: 9, maximum: 9 },
          }),
        );
        const label = Array.from(container.querySelectorAll('text')).find(
          (text) => text.textContent === 'HD',
        )!;
        const edges = Array.from(container.querySelectorAll('circle')).map(
          (circle) => {
            const [cy, r, stroke] = ['cy', 'r', 'stroke-width'].map((name) =>
              Number(circle.getAttribute(name)),
            );
            return { top: cy - r - stroke / 2, bottom: cy + r + stroke / 2 };
          },
        );
        expect(edges).toHaveLength(3);
        expect(Math.min(...edges.map(({ top }) => top))).toBeGreaterThan(
          Number(label.getAttribute('y')),
        );
        expect(Math.max(...edges.map(({ bottom }) => bottom))).toBeLessThan(
          pos.y + pos.height,
        );
      },
    );

    it.each([
      ['side torso of a quad', { x: 45, y: 55, width: 48, height: 85 }],
      ['center torso of a quad', { x: 95, y: 50, width: 110, height: 90 }],
      ['side torso of a tripod', { x: 30, y: 70, width: 65, height: 90 }],
    ])(
      'premium-material keeps the "REAR" label clear of its number on the %s',
      (_, pos) => {
        const { container } = renderInSvg(
          makeProps({
            variant: 'premium-material',
            label: 'LT',
            pos,
            showRear: true,
            data: { current: 20, maximum: 30, rear: 8 },
          }),
        );
        const label = Array.from(container.querySelectorAll('text')).find(
          (text) => text.textContent === 'REAR',
        )!;
        const [cy, r, stroke] = ['cy', 'r', 'stroke-width'].map((name) =>
          // The outer ring of the second badge.
          Number(container.querySelectorAll('circle')[3].getAttribute(name)),
        );
        expect(cy - r - stroke / 2).toBeGreaterThan(
          Number(label.getAttribute('y')),
        );
        expect(cy + r + stroke / 2).toBeLessThan(pos.y + pos.height);
      },
    );

    it('premium-material renders number badge', () => {
      const props = makeProps({
        variant: 'premium-material',
        data: { current: 30, maximum: 47 },
        showRear: false,
      });
      const { container } = renderInSvg(props);
      const texts = Array.from(container.querySelectorAll('text'));
      const values = texts.map((t) => t.textContent);
      expect(values).toContain('30');
    });
  });

  // =========================================================================
  // Variant-specific rear armor rendering
  // =========================================================================

  describe('rear armor rendering across variants', () => {
    it.each(ALL_VARIANTS)(
      '%s variant renders rear section when showRear is true',
      (variant) => {
        const withRear = makeProps({
          variant,
          showRear: true,
          data: ARMOR_DATA_PARTIAL,
        });
        const withoutRear = makeProps({
          variant,
          showRear: false,
          data: ARMOR_DATA_PARTIAL,
        });

        const { container: rearContainer } = renderInSvg(withRear);
        const { container: noRearContainer } = renderInSvg(withoutRear);

        const rearElements = rearContainer.querySelectorAll('*').length;
        const noRearElements = noRearContainer.querySelectorAll('*').length;
        expect(rearElements).toBeGreaterThan(noRearElements);
      },
    );
  });

  // =========================================================================
  // Edge cases
  // =========================================================================

  describe('edge cases', () => {
    it('uses the smaller number only in locations narrower than 40', () => {
      const sizeAt = (width: number) => {
        const { container } = renderInSvg(
          makeProps({ pos: { x: 0, y: 0, width, height: 120 } }),
        );
        return container.querySelector('text')?.style.fontSize;
      };
      expect(sizeAt(39)).toBe('14px');
      expect(sizeAt(40)).toBe('18px');
    });

    it('handles zero maximum armor gracefully', () => {
      const props = makeProps({
        data: { current: 0, maximum: 0 },
        showRear: false,
      });
      const { container } = renderInSvg(props);
      expect(container.querySelector('text')).not.toBeNull();
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    });

    it('handles current exceeding maximum', () => {
      const props = makeProps({
        data: { current: 100, maximum: 47 },
        showRear: false,
      });
      const { container } = renderInSvg(props);
      expect(container.querySelector('text')).not.toBeNull();
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    });
  });
});
