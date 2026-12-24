import React from 'react';

import type { UITheme } from '@/stores/useAppearanceStore';

import { AppIcon } from '@/components/ui/AppIcon';

export type SectionId =
  | 'appearance'
  | 'customizer'
  | 'vault'
  | 'p2p-sync'
  | 'ui-behavior'
  | 'accessibility'
  | 'audit'
  | 'reset';

export interface SectionConfig {
  id: SectionId;
  title: string;
  description?: string;
  icon: React.ReactNode;
}

export const SECTIONS: SectionConfig[] = [
  {
    id: 'appearance',
    title: 'Appearance',
    description:
      'Customize colors, fonts, and visual effects. Changes preview instantly but require saving.',
    icon: <AppIcon name="appearance" size="inline" />,
  },
  {
    id: 'customizer',
    title: 'Customizer',
    description: 'Configure the mech customizer interface',
    icon: <AppIcon name="customizer" size="inline" />,
  },
  {
    id: 'vault',
    title: 'Vault & Sharing',
    description: 'Manage your vault identity for sharing content',
    icon: <AppIcon name="share" size="inline" />,
  },
  {
    id: 'p2p-sync',
    title: 'P2P Sync',
    description: 'Share vault items with peers',
    icon: <AppIcon name="network" size="inline" />,
  },
  {
    id: 'ui-behavior',
    title: 'UI Behavior',
    description: 'Control how the interface behaves',
    icon: <AppIcon name="filter" size="inline" />,
  },
  {
    id: 'accessibility',
    title: 'Accessibility',
    description: 'Options for better accessibility',
    icon: <AppIcon name="eye" size="inline" />,
  },
  {
    id: 'audit',
    title: 'Audit Log',
    description: 'View event history and system logs',
    icon: <AppIcon name="clock" size="inline" />,
  },
  {
    id: 'reset',
    title: 'Reset',
    icon: <AppIcon name="refresh" size="inline" />,
  },
];

const VALID_SECTION_IDS: SectionId[] = [
  'appearance',
  'customizer',
  'vault',
  'p2p-sync',
  'ui-behavior',
  'accessibility',
  'audit',
  'reset',
];

export function isValidSectionId(hash: string): hash is SectionId {
  return VALID_SECTION_IDS.includes(hash as SectionId);
}

export const UI_THEME_INFO: Record<
  UITheme,
  { name: string; description: string; preview: string }
> = {
  gunmetal: {
    name: 'Gunmetal',
    description: 'Default. Cool graphite that leaves color to the equipment.',
    preview: 'theme-gunmetal',
  },
  cobalt: {
    name: 'Cobalt',
    description: 'Deep cobalt blue surfaces with crisp borders.',
    preview: 'theme-cobalt',
  },
  hangar: {
    name: 'Hangar',
    description: 'Warm carbon surfaces with a mech-bay feel.',
    preview: 'theme-hangar',
  },
  'olive-steel': {
    name: 'Olive steel',
    description: 'Muted olive-grey surfaces with a field-kit feel.',
    preview: 'theme-olive-steel',
  },
  petrol: {
    name: 'Petrol teal',
    description: 'Blue-green surfaces with an industrial feel.',
    preview: 'theme-petrol',
  },
  field: {
    name: 'Field olive',
    description: 'Olive surfaces with a military workshop feel.',
    preview: 'theme-field',
  },
  slate: {
    name: 'Classic slate',
    description: 'The original neutral gray-blue palette.',
    preview: 'theme-slate',
  },
  violet: {
    name: 'Royal violet',
    description: 'Deep purple surfaces with lavender borders.',
    preview: 'theme-violet',
  },
  burgundy: {
    name: 'Burgundy',
    description: 'Wine-red surfaces with muted rose borders.',
    preview: 'theme-burgundy',
  },
  copper: {
    name: 'Copper',
    description: 'Warm umber surfaces with copper borders.',
    preview: 'theme-copper',
  },
  neon: {
    name: 'Neon',
    description: 'Cyberpunk-inspired with glow effects',
    preview: 'theme-neon',
  },
  tactical: {
    name: 'Tactical',
    description: 'Military HUD style with monospace fonts',
    preview: 'theme-tactical',
  },
  minimal: {
    name: 'Obsidian',
    description: 'Graphite surfaces with minimal decoration',
    preview: 'theme-minimal',
  },
};
