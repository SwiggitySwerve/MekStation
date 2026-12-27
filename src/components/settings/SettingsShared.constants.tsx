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

export const UI_THEME_NAMES: Record<UITheme, string> = {
  gunmetal: 'Gunmetal',
  cobalt: 'Cobalt',
  hangar: 'Hangar',
  'olive-steel': 'Olive Steel',
  petrol: 'Petrol Teal',
  field: 'Field Olive',
  slate: 'Classic Slate',
  violet: 'Royal Violet',
  burgundy: 'Burgundy',
  copper: 'Copper',
  neon: 'Neon',
  tactical: 'Tactical',
  minimal: 'Obsidian',
};
