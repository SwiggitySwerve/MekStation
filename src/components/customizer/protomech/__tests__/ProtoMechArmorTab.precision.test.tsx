/**
 * Precision boundary tests for ProtoMechArmorPanelSection.
 *
 * MegaMek 48fcb2f64 RoundWeight.java:92-96 uses kilograms for ProtoMechs.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { createEmptyProtoMechArmorAllocation } from '@/unit-editor/protoMechState';

import type { ProtoMechArmorControls } from '../ProtoMechStructureTab.logic';

import { ProtoMechArmorPanelSection } from '../ProtoMechArmorTab.sections';

function makeControls(armorWeight: number | null): ProtoMechArmorControls {
  return {
    armorByLocation: createEmptyProtoMechArmorAllocation(),
    structureByLocation: createEmptyProtoMechArmorAllocation(),
    armorLocations: [],
    totalArmor: 3,
    locationLimits: createEmptyProtoMechArmorAllocation(),
    totalLimit: 24,
    errors: [],
    armorType: 18,
    armorWeight,
    handleArmorTypeChange: jest.fn(),
    handleAutoAllocateArmor: jest.fn(),
    handleClearAllArmor: jest.fn(),
    handleLocationArmorChange: jest.fn(),
  };
}

describe('ProtoMechArmorPanelSection armor weight precision', () => {
  it.each<[number | null, string]>([
    [0.225, '225 kg'],
    [0.075, '75 kg'],
    [0.05, '50 kg'],
    [0.01, '10 kg'],
    [0.001, '1 kg'],
    [0, '0 kg'],
    [-0.0004, '0 kg'],
    [null, 'Unavailable'],
    [Number.NaN, 'Unavailable'],
  ])('renders %p as %s', (armorWeight, expected) => {
    render(
      <ProtoMechArmorPanelSection
        readOnly={false}
        controls={makeControls(armorWeight)}
      />,
    );
    expect(screen.getByTestId('protomech-armor-weight')).toHaveTextContent(
      expected,
    );
  });
});
