/**
 * Aerospace Customizer Components
 *
 * Exports all aerospace customizer tab components and utilities.
 */

// Main customizer
export { AerospaceCustomizer } from './AerospaceCustomizer';
export type { AerospaceTabId } from './AerospaceCustomizer';

// Individual tabs (existing)
export { AerospaceStructureTab } from './AerospaceStructureTab';
export { AerospaceArmorTab } from './AerospaceArmorTab';
export { AerospaceEquipmentTab } from './AerospaceEquipmentTab';

// Placeholder tabs (wired by add-aerospace-construction)
export { AerospaceVelocityTab } from './AerospaceVelocityTab';
export { AerospaceBombTab } from './AerospaceBombTab';

// Utility components
export { AerospaceDiagram } from './AerospaceDiagram';
export { AerospaceStatusBar } from './AerospaceStatusBar';
