import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

export interface RuleSection {
  id: string;
  title: string;
  icon: React.ReactNode;
}

export const RULE_SECTIONS: RuleSection[] = [
  {
    id: 'structure',
    title: 'Internal Structure',
    icon: <AppIcon name="structure" />,
  },
  { id: 'engine', title: 'Engine', icon: <AppIcon name="engine" /> },
  { id: 'armor', title: 'Armor', icon: <AppIcon name="shield" /> },
  { id: 'heatsinks', title: 'Heat Sinks', icon: <AppIcon name="flame" /> },
  { id: 'gyro', title: 'Gyro', icon: <AppIcon name="orbit" /> },
  { id: 'movement', title: 'Movement', icon: <AppIcon name="movement" /> },
  {
    id: 'criticals',
    title: 'Critical Slots',
    icon: <AppIcon name="criticals" />,
  },
];
