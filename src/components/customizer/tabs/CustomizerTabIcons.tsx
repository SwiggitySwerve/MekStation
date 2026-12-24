/** Section tab icons for the customizer tab strip (static markup only). */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

export const CUSTOMIZER_TAB_ICONS: Record<string, React.ReactNode> = {
  overview: <AppIcon name="chart" size="inline" />,
  structure: <AppIcon name="structure" size="inline" />,
  armor: <AppIcon name="shield" size="inline" />,
  equipment: <AppIcon name="equipment" size="inline" />,
  criticals: <AppIcon name="criticals" size="inline" />,
  fluff: <AppIcon name="document" size="inline" />,
  preview: <AppIcon name="eye" size="inline" />,
};
