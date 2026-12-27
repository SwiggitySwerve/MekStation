import { act, renderHook } from '@testing-library/react';

import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useAppearanceStore } from '@/stores/useAppearanceStore';
import { useCustomizerSettingsStore } from '@/stores/useCustomizerSettingsStore';
import { useUIBehaviorStore } from '@/stores/useUIBehaviorStore';

beforeEach(() => {
  localStorage.clear();
  act(() => {
    useAppearanceStore.getState().resetToDefaults();
    useCustomizerSettingsStore.getState().resetToDefaults();
    useAccessibilityStore.getState().resetToDefaults();
    useUIBehaviorStore.getState().resetToDefaults();
  });
});

describe('useAppearanceStore', () => {
  describe('Draft / save / revert lifecycle', () => {
    it('initializes draft from current saved state', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => result.current.initDraftAppearance());
      expect(result.current.draftAppearance).toEqual({
        accentColor: 'amber',
        fontSize: 'medium',
        animationLevel: 'full',
        uiTheme: 'gunmetal',
      });
      expect(result.current.hasUnsavedUITheme).toBe(false);
      expect(result.current.hasUnsavedOtherAppearance).toBe(false);
    });

    it('setDraftAccentColor updates draft only and flags hasUnsavedOtherAppearance', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => result.current.setDraftAccentColor('cyan'));
      expect(result.current.draftAppearance?.accentColor).toBe('cyan');
      expect(result.current.accentColor).toBe('amber');
      expect(result.current.hasUnsavedOtherAppearance).toBe(true);
      expect(result.current.hasUnsavedUITheme).toBe(false);
    });

    it('setDraftUITheme updates draft only and flags hasUnsavedUITheme', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => result.current.setDraftUITheme('neon'));
      expect(result.current.draftAppearance?.uiTheme).toBe('neon');
      expect(result.current.uiTheme).toBe('gunmetal');
      expect(result.current.hasUnsavedUITheme).toBe(true);
      expect(result.current.hasUnsavedOtherAppearance).toBe(false);
    });

    it('saveUITheme commits only the theme slice and clears its unsaved flag', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => {
        result.current.setDraftAccentColor('cyan');
        result.current.setDraftUITheme('neon');
        result.current.saveUITheme();
      });
      expect(result.current.uiTheme).toBe('neon');
      expect(result.current.hasUnsavedUITheme).toBe(false);
      // Other appearance still draft-only.
      expect(result.current.accentColor).toBe('amber');
      expect(result.current.hasUnsavedOtherAppearance).toBe(true);
    });

    it('saveOtherAppearance commits non-theme settings only', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => {
        result.current.setDraftAccentColor('cyan');
        result.current.setDraftFontSize('large');
        result.current.setDraftUITheme('neon');
        result.current.saveOtherAppearance();
      });
      expect(result.current.accentColor).toBe('cyan');
      expect(result.current.fontSize).toBe('large');
      expect(result.current.hasUnsavedOtherAppearance).toBe(false);
      // Theme still draft-only.
      expect(result.current.uiTheme).toBe('gunmetal');
      expect(result.current.hasUnsavedUITheme).toBe(true);
    });

    it('revertAppearance discards draft and clears flags', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => {
        result.current.setDraftAccentColor('cyan');
        result.current.setDraftUITheme('neon');
        result.current.revertAppearance();
      });
      expect(result.current.draftAppearance).toBeNull();
      expect(result.current.hasUnsavedUITheme).toBe(false);
      expect(result.current.hasUnsavedOtherAppearance).toBe(false);
    });
  });

  describe('Reset', () => {
    it('resetToDefaults restores defaults and clears draft state', () => {
      const { result } = renderHook(() => useAppearanceStore());
      act(() => {
        result.current.setAccentColor('violet');
        useAppearanceStore.setState({
          fontSize: 'large',
          animationLevel: 'none',
        });
        result.current.setUITheme('neon');
        result.current.setDraftAccentColor('cyan');
      });
      act(() => result.current.resetToDefaults());
      expect(result.current.accentColor).toBe('amber');
      expect(result.current.fontSize).toBe('medium');
      expect(result.current.animationLevel).toBe('full');
      expect(result.current.uiTheme).toBe('gunmetal');
      expect(result.current.draftAppearance).toBeNull();
      expect(result.current.hasUnsavedUITheme).toBe(false);
      expect(result.current.hasUnsavedOtherAppearance).toBe(false);
    });
  });
});

describe('useCustomizerSettingsStore', () => {
  describe('Direct setters', () => {
    it('setArmorDiagramVariant accepts every variant', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      const variants = [
        'clean-tech',
        'neon-operator',
        'tactical-hud',
        'premium-material',
      ] as const;
      variants.forEach((variant) => {
        act(() => result.current.setArmorDiagramVariant(variant));
        expect(result.current.armorDiagramVariant).toBe(variant);
      });
    });

    it('maps the retired MegaMek preference to Standard', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.setArmorDiagramVariant('megamek'));
      expect(result.current.armorDiagramVariant).toBe('clean-tech');
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramVariant('megamek');
      });
      expect(result.current.draftCustomizer?.armorDiagramVariant).toBe(
        'clean-tech',
      );
    });

    it('setArmorDiagramMode toggles between schematic and silhouette', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.setArmorDiagramMode('schematic'));
      expect(result.current.armorDiagramMode).toBe('schematic');
      act(() => result.current.setArmorDiagramMode('silhouette'));
      expect(result.current.armorDiagramMode).toBe('silhouette');
    });
  });

  describe('Draft / save / revert lifecycle', () => {
    it('initDraftCustomizer seeds draft from current saved state', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.initDraftCustomizer());
      expect(result.current.draftCustomizer).toEqual({
        armorDiagramMode: 'silhouette',
        armorDiagramVariant: 'clean-tech',
      });
      expect(result.current.hasUnsavedCustomizer).toBe(false);
    });

    it('setDraftArmorDiagramVariant flags unsaved without persisting', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramVariant('tactical-hud');
      });
      expect(result.current.draftCustomizer?.armorDiagramVariant).toBe(
        'tactical-hud',
      );
      expect(result.current.armorDiagramVariant).toBe('clean-tech');
      expect(result.current.hasUnsavedCustomizer).toBe(true);
    });

    it('setDraftArmorDiagramMode flags unsaved without persisting', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramMode('schematic');
      });
      expect(result.current.draftCustomizer?.armorDiagramMode).toBe(
        'schematic',
      );
      expect(result.current.armorDiagramMode).toBe('silhouette');
      expect(result.current.hasUnsavedCustomizer).toBe(true);
    });

    it('saveCustomizer persists both mode and variant atomically', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramMode('schematic');
        result.current.setDraftArmorDiagramVariant('tactical-hud');
        result.current.saveCustomizer();
      });
      expect(result.current.armorDiagramMode).toBe('schematic');
      expect(result.current.armorDiagramVariant).toBe('tactical-hud');
      expect(result.current.hasUnsavedCustomizer).toBe(false);
    });

    it('revertCustomizer drops draft and keeps saved state intact', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramVariant('tactical-hud');
        result.current.revertCustomizer();
      });
      expect(result.current.armorDiagramVariant).toBe('clean-tech');
      expect(result.current.draftCustomizer).toBeNull();
    });

    it('getEffectiveArmorDiagramVariant prefers draft over saved', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramVariant('tactical-hud');
      });
      expect(result.current.getEffectiveArmorDiagramVariant()).toBe(
        'tactical-hud',
      );
    });

    it('getEffectiveArmorDiagramVariant falls back to saved when no draft', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.setArmorDiagramVariant('neon-operator'));
      expect(result.current.getEffectiveArmorDiagramVariant()).toBe(
        'neon-operator',
      );
    });

    it('getEffectiveArmorDiagramMode prefers draft over saved', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramMode('schematic');
      });
      expect(result.current.getEffectiveArmorDiagramMode()).toBe('schematic');
    });

    it('getEffectiveArmorDiagramMode falls back to saved when no draft', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.setArmorDiagramMode('schematic'));
      expect(result.current.getEffectiveArmorDiagramMode()).toBe('schematic');
    });

    it('preserves the other draft field when only one is updated', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramMode('schematic');
      });
      expect(result.current.draftCustomizer?.armorDiagramVariant).toBe(
        'clean-tech',
      );

      act(() => result.current.setDraftArmorDiagramVariant('tactical-hud'));
      expect(result.current.draftCustomizer?.armorDiagramMode).toBe(
        'schematic',
      );
      expect(result.current.draftCustomizer?.armorDiagramVariant).toBe(
        'tactical-hud',
      );
    });

    it('saveCustomizer is a no-op when draftCustomizer is null', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => result.current.setArmorDiagramVariant('tactical-hud'));
      act(() => result.current.saveCustomizer());
      expect(result.current.armorDiagramVariant).toBe('tactical-hud');
    });

    it('resetToDefaults clears draft customizer state', () => {
      const { result } = renderHook(() => useCustomizerSettingsStore());
      act(() => {
        result.current.initDraftCustomizer();
        result.current.setDraftArmorDiagramVariant('tactical-hud');
      });
      expect(result.current.draftCustomizer).not.toBeNull();
      expect(result.current.hasUnsavedCustomizer).toBe(true);
      act(() => result.current.resetToDefaults());
      expect(result.current.draftCustomizer).toBeNull();
      expect(result.current.hasUnsavedCustomizer).toBe(false);
    });
  });
});

describe('useAccessibilityStore', () => {
  it('toggles high contrast', () => {
    const { result } = renderHook(() => useAccessibilityStore());
    act(() => result.current.setHighContrast(true));
    expect(result.current.highContrast).toBe(true);
  });

  it('toggles reduce motion', () => {
    const { result } = renderHook(() => useAccessibilityStore());
    act(() => result.current.setReduceMotion(true));
    expect(result.current.reduceMotion).toBe(true);
  });

  it('resetToDefaults restores both flags', () => {
    const { result } = renderHook(() => useAccessibilityStore());
    act(() => {
      result.current.setHighContrast(true);
      result.current.setReduceMotion(true);
    });
    act(() => result.current.resetToDefaults());
    expect(result.current.highContrast).toBe(false);
    expect(result.current.reduceMotion).toBe(false);
  });
});

describe('useUIBehaviorStore', () => {
  it('toggles confirm on close', () => {
    const { result } = renderHook(() => useUIBehaviorStore());
    act(() => result.current.setConfirmOnClose(false));
    expect(result.current.confirmOnClose).toBe(false);
  });

  it('toggles show tooltips', () => {
    const { result } = renderHook(() => useUIBehaviorStore());
    act(() => result.current.setShowTooltips(false));
    expect(result.current.showTooltips).toBe(false);
  });

  it('resetToDefaults restores all behavior flags', () => {
    const { result } = renderHook(() => useUIBehaviorStore());
    act(() => {
      result.current.setConfirmOnClose(false);
      result.current.setShowTooltips(false);
    });
    act(() => result.current.resetToDefaults());
    expect(result.current.confirmOnClose).toBe(true);
    expect(result.current.showTooltips).toBe(true);
  });
});
