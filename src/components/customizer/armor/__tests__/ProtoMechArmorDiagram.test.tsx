/**
 * Unit tests for ProtoMechArmorDiagram.
 *
 * Validates:
 *  - 5 standard location blocks always rendered (Head, Torso, LA, RA, Legs)
 *  - Main Gun location appears only when hasMainGun is true
 *  - Blocks reflect armorByLocation values and per-location limits
 *
 * The diagram only shows armor; editing is covered by ProtoMechArmorTab.test.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { ProtoMechArmorDiagram } from '@/components/customizer/protomech/ProtoMechArmorDiagram';
import { useProtoMechStore, ProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { computeProtoStructure } from '@/utils/construction/protomech';

jest.mock('@/stores/useProtoMechStore');
const mockUseProtoMechStore = useProtoMechStore as jest.MockedFunction<
  typeof useProtoMechStore
>;

function makeState(overrides: Record<string, unknown> = {}) {
  return {
    tonnage: 5,
    hasMainGun: false,
    chassisType: ProtoChassis.BIPED,
    structureByLocation: computeProtoStructure(5, ProtoChassis.BIPED, false),
    armorByLocation: {
      [ProtoMechLocation.HEAD]: 1,
      [ProtoMechLocation.TORSO]: 3,
      [ProtoMechLocation.LEFT_ARM]: 2,
      [ProtoMechLocation.RIGHT_ARM]: 2,
      [ProtoMechLocation.LEGS]: 2,
      [ProtoMechLocation.MAIN_GUN]: 0,
    },
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseProtoMechStore.mockImplementation((selector) =>
    selector(makeState() as unknown as ProtoMechStore),
  );
});

describe('ProtoMechArmorDiagram', () => {
  it('renders all 5 base location blocks', () => {
    render(<ProtoMechArmorDiagram />);
    expect(screen.getByLabelText(/^Head armor:/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Torso armor:/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^LA armor:/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^RA armor:/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Legs armor:/)).toBeInTheDocument();
  });

  it('does not render the Main Gun block when hasMainGun is false', () => {
    render(<ProtoMechArmorDiagram />);
    expect(screen.queryByLabelText(/^MG armor:/)).not.toBeInTheDocument();
  });

  it('renders the Main Gun block when hasMainGun is true', () => {
    mockUseProtoMechStore.mockImplementation((selector) =>
      selector(makeState({ hasMainGun: true }) as unknown as ProtoMechStore),
    );
    render(<ProtoMechArmorDiagram />);
    expect(screen.getByLabelText(/^MG armor:/)).toBeInTheDocument();
  });

  it('blocks reflect armorByLocation values from the store', () => {
    render(<ProtoMechArmorDiagram />);
    expect(screen.getByLabelText('Head armor: 1 of 4')).toBeInTheDocument();
    expect(screen.getByLabelText('Torso armor: 3 of 10')).toBeInTheDocument();
  });

  it('prints each location once, as armor of its maximum', () => {
    render(<ProtoMechArmorDiagram />);
    // Pinned TestProtoMek uses twice original torso structure.
    expect(screen.getByLabelText('Torso armor: 3 of 10')).toHaveTextContent(
      /^Torso3\/10$/,
    );
  });

  it('says N/A for a location that can carry no armor', () => {
    mockUseProtoMechStore.mockImplementation((selector) =>
      selector(
        makeState({
          chassisType: ProtoChassis.QUAD,
          structureByLocation: computeProtoStructure(
            5,
            ProtoChassis.QUAD,
            false,
          ),
          armorByLocation: { [ProtoMechLocation.TORSO]: 3 },
        }) as unknown as ProtoMechStore,
      ),
    );
    render(<ProtoMechArmorDiagram />);
    expect(screen.getByLabelText('LA armor: 0 of 0')).toHaveTextContent(
      /^LAN\/A$/,
    );
  });

  it('uses current Quad topology and manual original structure for limits', () => {
    mockUseProtoMechStore.mockImplementation((selector) =>
      selector(
        makeState({
          chassisType: ProtoChassis.QUAD,
          structureByLocation: {
            ...computeProtoStructure(5, ProtoChassis.QUAD, false),
            [ProtoMechLocation.TORSO]: 7,
          },
        }) as unknown as ProtoMechStore,
      ),
    );
    render(<ProtoMechArmorDiagram />);
    expect(screen.getByLabelText('LA armor: 2 of 0')).toBeInTheDocument();
    expect(screen.getByLabelText('Torso armor: 3 of 14')).toBeInTheDocument();
  });
});
