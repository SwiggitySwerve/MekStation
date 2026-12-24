import type { TabItem } from '@/components/ui';
import type { UITheme } from '@/stores/useAppearanceStore';

export type SectionId =
  | 'appearance'
  | 'customizer'
  | 'vault'
  | 'p2p-sync'
  | 'ui-behavior'
  | 'accessibility'
  | 'audit'
  | 'reset';

/** One tab each; the id is also the URL hash that opens it. */
export const SECTIONS: readonly TabItem<SectionId>[] = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'customizer', label: 'Customizer' },
  { id: 'vault', label: 'Vault & Sharing' },
  { id: 'p2p-sync', label: 'P2P Sync' },
  { id: 'ui-behavior', label: 'UI Behavior' },
  { id: 'accessibility', label: 'Accessibility' },
  { id: 'audit', label: 'Audit Log' },
  { id: 'reset', label: 'Reset' },
];

export function isValidSectionId(hash: string): hash is SectionId {
  return SECTIONS.some((section) => section.id === hash);
}

export const UI_THEME_INFO: Record<UITheme, { name: string; preview: string }> =
  {
    gunmetal: {
      name: 'Gunmetal',
      preview: 'theme-gunmetal',
    },
    cobalt: {
      name: 'Cobalt',
      preview: 'theme-cobalt',
    },
    hangar: {
      name: 'Hangar',
      preview: 'theme-hangar',
    },
    'olive-steel': {
      name: 'Olive Steel',
      preview: 'theme-olive-steel',
    },
    petrol: {
      name: 'Petrol Teal',
      preview: 'theme-petrol',
    },
    field: {
      name: 'Field Olive',
      preview: 'theme-field',
    },
    slate: {
      name: 'Classic Slate',
      preview: 'theme-slate',
    },
    violet: {
      name: 'Royal Violet',
      preview: 'theme-violet',
    },
    burgundy: {
      name: 'Burgundy',
      preview: 'theme-burgundy',
    },
    copper: {
      name: 'Copper',
      preview: 'theme-copper',
    },
    neon: {
      name: 'Neon',
      preview: 'theme-neon',
    },
    tactical: {
      name: 'Tactical',
      preview: 'theme-tactical',
    },
    minimal: {
      name: 'Obsidian',
      preview: 'theme-minimal',
    },
  };
