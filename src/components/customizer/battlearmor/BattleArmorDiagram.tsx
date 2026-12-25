/**
 * BattleArmorDiagram (compatibility wrapper)
 *
 * Renders {@link BattleArmorPipGrid} under the `<BattleArmorDiagram />`
 * name that `BattleArmorCustomizer`'s overview sidebar imports.
 *
 * @deprecated Import {@link BattleArmorPipGrid} directly.
 */

import React from 'react';

import { BattleArmorPipGrid } from './BattleArmorPipGrid';

interface BattleArmorDiagramProps {
  className?: string;
}

export function BattleArmorDiagram({
  className = '',
}: BattleArmorDiagramProps): React.ReactElement {
  return <BattleArmorPipGrid className={className} />;
}
