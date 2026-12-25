/**
 * GlobalStyleProvider Tests
 *
 * Tests for the global style infrastructure including:
 * - Theme class application to body
 * - CSS variable updates for accent colors
 * - Draft/preview system for settings
 * - Reduce motion accessibility support
 */

import { render, act } from '@testing-library/react';
import { readFileSync } from 'fs';
import path from 'path';
import React from 'react';

import { GlobalStyleProvider } from '@/components/GlobalStyleProvider';
import { ACCENT_COLOR_CSS, FONT_SIZE_CSS } from '@/constants/appearance';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useAppearanceStore } from '@/stores/useAppearanceStore';

// Reset stores before each test (appearance + accessibility are the only
// slices GlobalStyleProvider reads from after the PR3 store retirement).
beforeEach(() => {
  act(() => {
    useAppearanceStore.getState().resetToDefaults();
    useAccessibilityStore.getState().resetToDefaults();
  });

  // Clear body classes
  document.body.className = '';

  // Clear inline styles on root
  document.documentElement.style.cssText = '';
});

describe('GlobalStyleProvider', () => {
  describe('Theme Class Application', () => {
    it('should apply default theme class to body', () => {
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-gunmetal')).toBe(true);
      expect(
        document.documentElement.classList.contains('theme-gunmetal'),
      ).toBe(true);
      expect(document.documentElement.dataset.colorScheme).toBe('dark');
    });

    it('should apply neon theme class when uiTheme is neon', () => {
      act(() => {
        useAppearanceStore.getState().setUITheme('neon');
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-neon')).toBe(true);
      expect(document.body.classList.contains('theme-gunmetal')).toBe(false);
    });

    it('should apply tactical theme class when uiTheme is tactical', () => {
      act(() => {
        useAppearanceStore.getState().setUITheme('tactical');
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-tactical')).toBe(true);
    });

    it('should apply minimal theme class when uiTheme is minimal', () => {
      act(() => {
        useAppearanceStore.getState().setUITheme('minimal');
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-minimal')).toBe(true);
    });

    it('clears palette classes when previewing, saving and reverting', () => {
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );
      act(() => useAppearanceStore.getState().setDraftUITheme('petrol'));
      expect(document.body.className).toBe('theme-petrol');
      act(() => useAppearanceStore.getState().saveUITheme());
      act(() => useAppearanceStore.getState().setDraftUITheme('field'));
      expect(document.body.className).toBe('theme-field');
      act(() => useAppearanceStore.getState().revertAppearance());
      expect(document.body.className).toBe('theme-petrol');
      act(() => useAppearanceStore.getState().setUITheme('slate'));
      expect(document.body.className).toBe('theme-slate');
      act(() => useAppearanceStore.getState().resetToDefaults());
      expect(document.body.className).toBe('theme-gunmetal');
    });

    it('should remove old theme class when switching themes', () => {
      act(() => {
        useAppearanceStore.getState().setUITheme('neon');
      });

      const { rerender } = render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-neon')).toBe(true);

      act(() => {
        useAppearanceStore.getState().setUITheme('tactical');
      });

      rerender(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-tactical')).toBe(true);
      expect(document.body.classList.contains('theme-neon')).toBe(false);
    });
  });

  describe('Accent Color CSS Variables', () => {
    it('should set amber accent color variables by default', () => {
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-primary')).toBe(
        ACCENT_COLOR_CSS.amber.primary,
      );
      expect(root.style.getPropertyValue('--accent-hover')).toBe(
        ACCENT_COLOR_CSS.amber.hover,
      );
      expect(root.style.getPropertyValue('--accent-muted')).toBe(
        ACCENT_COLOR_CSS.amber.muted,
      );
    });

    it('should update accent variables when accent color changes', () => {
      const { rerender } = render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      act(() => {
        useAppearanceStore.getState().setAccentColor('cyan');
      });

      rerender(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-primary')).toBe(
        ACCENT_COLOR_CSS.cyan.primary,
      );
      expect(root.style.getPropertyValue('--accent-hover')).toBe(
        ACCENT_COLOR_CSS.cyan.hover,
      );
    });

    it('should support all accent colors', () => {
      const accentColors = [
        'amber',
        'cyan',
        'emerald',
        'rose',
        'violet',
        'blue',
      ] as const;

      accentColors.forEach((color) => {
        act(() => {
          useAppearanceStore.getState().setAccentColor(color);
        });

        render(
          <GlobalStyleProvider>
            <div>Test</div>
          </GlobalStyleProvider>,
        );

        const root = document.documentElement;
        expect(root.style.getPropertyValue('--accent-primary')).toBe(
          ACCENT_COLOR_CSS[color].primary,
        );
      });
    });
  });

  describe('Font Size CSS Variables', () => {
    it('should set medium font size by default', () => {
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--font-size-base')).toBe(
        FONT_SIZE_CSS.medium,
      );
    });

    it('should update font size variable when changed', () => {
      const { rerender } = render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      act(() => {
        useAppearanceStore.getState().setFontSize('large');
      });

      rerender(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--font-size-base')).toBe(
        FONT_SIZE_CSS.large,
      );
    });
  });

  describe('Font Size Effect', () => {
    it('sizes the page text from the chosen value', () => {
      const css = readFileSync(
        path.join(process.cwd(), 'src/styles/globals.css'),
        'utf8',
      );

      expect(css).toMatch(/^html \{[^}]*font-size: var\(--font-size-base\);/m);
    });

    it("leaves Medium at the browser's own text size", () => {
      expect(FONT_SIZE_CSS).toEqual({
        small: '87.5%',
        medium: '100%',
        large: '112.5%',
      });
    });
  });

  describe('Draft/Preview System', () => {
    it('should use draft theme for preview when draft exists', () => {
      // Initialize draft
      act(() => {
        useAppearanceStore.getState().initDraftAppearance();
      });

      // Set draft theme different from saved
      act(() => {
        useAppearanceStore.getState().setDraftUITheme('neon');
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      // Should show draft theme (neon) not saved theme (default)
      expect(document.body.classList.contains('theme-neon')).toBe(true);
    });

    it('should use draft accent color for preview when draft exists', () => {
      act(() => {
        useAppearanceStore.getState().initDraftAppearance();
        useAppearanceStore.getState().setDraftAccentColor('violet');
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-primary')).toBe(
        ACCENT_COLOR_CSS.violet.primary,
      );
    });

    it('should revert to saved values when draft is cleared', () => {
      // Set saved theme to tactical
      act(() => {
        useAppearanceStore.getState().setUITheme('tactical');
      });

      // Initialize and modify draft
      act(() => {
        useAppearanceStore.getState().initDraftAppearance();
        useAppearanceStore.getState().setDraftUITheme('neon');
      });

      const { rerender } = render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('theme-neon')).toBe(true);

      // Revert draft
      act(() => {
        useAppearanceStore.getState().revertAppearance();
      });

      rerender(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      // Should now show saved theme
      expect(document.body.classList.contains('theme-tactical')).toBe(true);
      expect(document.body.classList.contains('theme-neon')).toBe(false);
    });
  });

  describe('Reduce Motion', () => {
    it('should not have reduce-motion class by default', () => {
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('reduce-motion')).toBe(false);
    });

    it('should add reduce-motion class when enabled', () => {
      act(() => {
        useAccessibilityStore.getState().setReduceMotion(true);
      });

      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('reduce-motion')).toBe(true);
    });

    it('should remove reduce-motion class when disabled', () => {
      act(() => {
        useAccessibilityStore.getState().setReduceMotion(true);
      });

      const { rerender } = render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('reduce-motion')).toBe(true);

      act(() => {
        useAccessibilityStore.getState().setReduceMotion(false);
      });

      rerender(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );

      expect(document.body.classList.contains('reduce-motion')).toBe(false);
    });
  });

  it.each([
    ['full', false],
    ['reduced', false],
    ['none', true],
  ] as const)(
    'stops interface transitions only at animation level none (%s)',
    (level, still) => {
      act(() => useAppearanceStore.getState().setAnimationLevel(level));
      render(
        <GlobalStyleProvider>
          <div>Test</div>
        </GlobalStyleProvider>,
      );
      expect(document.body.classList.contains('reduce-motion')).toBe(still);
    },
  );

  it('follows the High Contrast setting', () => {
    render(
      <GlobalStyleProvider>
        <div>Test</div>
      </GlobalStyleProvider>,
    );
    for (const enabled of [true, false]) {
      act(() => useAccessibilityStore.getState().setHighContrast(enabled));
      for (const element of [document.documentElement, document.body]) {
        expect(element.classList.contains('high-contrast')).toBe(enabled);
      }
    }
  });

  describe('Children Rendering', () => {
    it('should render children', () => {
      const { getByText } = render(
        <GlobalStyleProvider>
          <div>Child Content</div>
        </GlobalStyleProvider>,
      );

      expect(getByText('Child Content')).toBeInTheDocument();
    });

    it('should render multiple children', () => {
      const { getByText } = render(
        <GlobalStyleProvider>
          <div>First Child</div>
          <div>Second Child</div>
        </GlobalStyleProvider>,
      );

      expect(getByText('First Child')).toBeInTheDocument();
      expect(getByText('Second Child')).toBeInTheDocument();
    });
  });
});
