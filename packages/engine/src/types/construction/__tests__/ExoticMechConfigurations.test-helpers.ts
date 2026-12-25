/**
 * Exotic Mech Configurations Integration Tests
 *
 * Tests for exotic mech configurations (Quad, LAM, Tripod, QuadVee):
 * - Configuration registry definitions
 * - Armor diagram data handling
 * - Mode switching for transformable units
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  MechConfiguration,
  QuadVeeMode,
  configurationRegistry,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';

// ============================================================================
// Configuration Registry Tests
// ============================================================================

describe('Configuration Registry Integration', () => {
  describe('getConfiguration', () => {
    it('should return valid definition for QUAD', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUAD,
      );
      expect(config.id).toBe(MechConfiguration.QUAD);
      expect(config.displayName).toBe('Quad');
      expect(config.locations).toHaveLength(8);
    });

    it('should return valid definition for LAM', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.LAM,
      );
      expect(config.id).toBe(MechConfiguration.LAM);
      expect(config.displayName).toBe('Land-Air Mech');
      expect(config.locations).toHaveLength(8);
      expect(config.modes).toBeDefined();
      expect(config.modes?.length).toBe(3); // Mech, AirMech, Fighter
    });

    it('should return valid definition for TRIPOD', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.TRIPOD,
      );
      expect(config.id).toBe(MechConfiguration.TRIPOD);
      expect(config.displayName).toBe('Tripod');
      expect(config.locations).toHaveLength(9); // 8 + center leg
    });

    it('should return valid definition for QUADVEE', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUADVEE,
      );
      expect(config.id).toBe(MechConfiguration.QUADVEE);
      expect(config.displayName).toBe('QuadVee');
      expect(config.locations).toHaveLength(8);
      expect(config.requiredEquipment).toBeDefined();
    });
  });

  describe('isQuadConfiguration', () => {
    it('should return true for QUAD', () => {
      expect(
        configurationRegistry.isQuadConfiguration(MechConfiguration.QUAD),
      ).toBe(true);
    });

    it('should return true for QUADVEE', () => {
      expect(
        configurationRegistry.isQuadConfiguration(MechConfiguration.QUADVEE),
      ).toBe(true);
    });

    it('should return false for BIPED', () => {
      expect(
        configurationRegistry.isQuadConfiguration(MechConfiguration.BIPED),
      ).toBe(false);
    });

    it('should return false for LAM', () => {
      expect(
        configurationRegistry.isQuadConfiguration(MechConfiguration.LAM),
      ).toBe(false);
    });
  });

  describe('isTransformingConfiguration', () => {
    it('should return true for LAM', () => {
      expect(
        configurationRegistry.isTransformingConfiguration(
          MechConfiguration.LAM,
        ),
      ).toBe(true);
    });

    it('should return true for QUADVEE', () => {
      expect(
        configurationRegistry.isTransformingConfiguration(
          MechConfiguration.QUADVEE,
        ),
      ).toBe(true);
    });

    it('should return false for BIPED', () => {
      expect(
        configurationRegistry.isTransformingConfiguration(
          MechConfiguration.BIPED,
        ),
      ).toBe(false);
    });

    it('should return false for QUAD', () => {
      expect(
        configurationRegistry.isTransformingConfiguration(
          MechConfiguration.QUAD,
        ),
      ).toBe(false);
    });
  });
});

// ============================================================================
// Location Set Tests
// ============================================================================

describe('Configuration Location Sets', () => {
  describe('getLocationsForConfig', () => {
    it('should return 8 locations for BIPED', () => {
      const locations = getLocationsForConfig(MechConfiguration.BIPED);
      expect(locations).toHaveLength(8);
      expect(locations).toContain(MechLocation.LEFT_ARM);
      expect(locations).toContain(MechLocation.RIGHT_ARM);
    });

    it('should return 8 quad locations for QUAD', () => {
      const locations = getLocationsForConfig(MechConfiguration.QUAD);
      expect(locations).toHaveLength(8);
      expect(locations).toContain(MechLocation.FRONT_LEFT_LEG);
      expect(locations).toContain(MechLocation.REAR_RIGHT_LEG);
      expect(locations).not.toContain(MechLocation.LEFT_ARM);
    });

    it('should return 9 locations for TRIPOD', () => {
      const locations = getLocationsForConfig(MechConfiguration.TRIPOD);
      expect(locations).toHaveLength(9);
      expect(locations).toContain(MechLocation.CENTER_LEG);
      expect(locations).toContain(MechLocation.LEFT_ARM);
    });

    it('should return quad locations for QUADVEE', () => {
      const locations = getLocationsForConfig(MechConfiguration.QUADVEE);
      expect(locations).toHaveLength(8);
      expect(locations).toContain(MechLocation.FRONT_LEFT_LEG);
      expect(locations).not.toContain(MechLocation.LEFT_ARM);
    });

    it('should return biped locations for LAM', () => {
      const locations = getLocationsForConfig(MechConfiguration.LAM);
      expect(locations).toHaveLength(8);
      expect(locations).toContain(MechLocation.LEFT_ARM);
    });
  });
});

// ============================================================================
// Mode System Tests
// ============================================================================

describe('Transformable Configuration Modes', () => {
  describe('QuadVee Modes', () => {
    it('should have two modes defined', () => {
      const modes = configurationRegistry.getQuadVeeModes();
      expect(modes).toHaveLength(2);
    });

    it('should have Mech and Vehicle modes', () => {
      const modes = configurationRegistry.getQuadVeeModes();
      const modeValues = modes.map((m) => m.mode);

      expect(modeValues).toContain(QuadVeeMode.MECH);
      expect(modeValues).toContain(QuadVeeMode.VEHICLE);
    });

    it('should provide mode definitions with movement types', () => {
      const mechMode = configurationRegistry.getQuadVeeModeDefinition(
        QuadVeeMode.MECH,
      );
      const vehicleMode = configurationRegistry.getQuadVeeModeDefinition(
        QuadVeeMode.VEHICLE,
      );

      expect(mechMode?.movementType).toBe('ground');
      expect(vehicleMode?.movementType).toBe('tracked');
    });
  });
});

// ============================================================================
// Required Equipment Tests
// ============================================================================

describe('Required Equipment', () => {
  describe('QuadVee Required Equipment', () => {
    it('should require conversion equipment', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUADVEE,
      );
      const required = config.requiredEquipment;

      expect(required).toBeDefined();
      expect(
        required?.some((e) => e.equipmentId === 'conversion-equipment'),
      ).toBe(true);
    });

    it('should specify conversion equipment in all legs', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUADVEE,
      );
      const conversion = config.requiredEquipment?.find(
        (e) => e.equipmentId === 'conversion-equipment',
      );

      expect(conversion?.locations).toContain(MechLocation.FRONT_LEFT_LEG);
      expect(conversion?.locations).toContain(MechLocation.FRONT_RIGHT_LEG);
      expect(conversion?.locations).toContain(MechLocation.REAR_LEFT_LEG);
      expect(conversion?.locations).toContain(MechLocation.REAR_RIGHT_LEG);
    });
  });
});

// ============================================================================
// Diagram Component Name Tests
// ============================================================================

describe('Diagram Component Names', () => {
  it('should return QuadArmorDiagram for QUAD', () => {
    const name = configurationRegistry.getDiagramComponentName(
      MechConfiguration.QUAD,
    );
    expect(name).toBe('QuadArmorDiagram');
  });

  it('should return LAMArmorDiagram for LAM', () => {
    const name = configurationRegistry.getDiagramComponentName(
      MechConfiguration.LAM,
    );
    expect(name).toBe('LAMArmorDiagram');
  });

  it('should return TripodArmorDiagram for TRIPOD', () => {
    const name = configurationRegistry.getDiagramComponentName(
      MechConfiguration.TRIPOD,
    );
    expect(name).toBe('TripodArmorDiagram');
  });

  it('should return QuadVeeArmorDiagram for QUADVEE', () => {
    const name = configurationRegistry.getDiagramComponentName(
      MechConfiguration.QUADVEE,
    );
    expect(name).toBe('QuadVeeArmorDiagram');
  });

  it('should return BipedArmorDiagram for BIPED', () => {
    const name = configurationRegistry.getDiagramComponentName(
      MechConfiguration.BIPED,
    );
    expect(name).toBe('BipedArmorDiagram');
  });
});

// ============================================================================
// Prohibited Equipment Tests
// ============================================================================

describe('Prohibited Equipment', () => {
  describe('Other Configurations', () => {
    it('should not prohibit equipment for QUAD', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUAD,
      );
      expect(config.prohibitedEquipment).toHaveLength(0);
    });

    it('should not prohibit equipment for TRIPOD', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.TRIPOD,
      );
      expect(config.prohibitedEquipment).toHaveLength(0);
    });

    it('should not prohibit equipment for QUADVEE', () => {
      const config = configurationRegistry.getConfiguration(
        MechConfiguration.QUADVEE,
      );
      expect(config.prohibitedEquipment).toHaveLength(0);
    });
  });
});

// ============================================================================
// Max Tonnage Tests
// ============================================================================

describe('Configuration Max Tonnage', () => {
  it('should return undefined for TRIPOD (no limit)', () => {
    const maxTonnage = configurationRegistry.getMaxTonnage(
      MechConfiguration.TRIPOD,
    );
    expect(maxTonnage).toBeUndefined();
  });

  it('should return undefined for QUADVEE (no limit)', () => {
    const maxTonnage = configurationRegistry.getMaxTonnage(
      MechConfiguration.QUADVEE,
    );
    expect(maxTonnage).toBeUndefined();
  });
});
