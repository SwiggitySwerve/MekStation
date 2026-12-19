/**
 * Reference-stable section omission memo, BattleMiniatures integration, and
 * print/mount fallback on disclosed section loss.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/tactical-map-interface/spec.md
 */
import { render, waitFor } from '@testing-library/react';
import React from 'react';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  Facing,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';

import type { IBattleMiniature } from '../types';

import { loadModel } from '../../miniatureAssets/load';
import {
  SectionId,
  omittedSectionsForLocations,
} from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { BattleMiniatures, useBattleMiniatures } from '../BattleMiniatures';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { displayModels, type IBattleRoster } from '../requests';
import {
  createBodyResolver,
  resolveBody,
  resolveCustomBody,
} from '../resolveBody';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return { ...actual, loadModel: jest.fn(actual.loadModel) };
});

const part = (id: string, section: SectionId): IMechPart => ({
  id,
  section,
  size: [2, 2, 2],
  center: [0, 0, 1],
  bevel: 0,
  group:
    section === SectionId.LEFT_THIGH || section === SectionId.LEFT_SHIN
      ? MechPartGroup.Lower
      : MechPartGroup.Upper,
  material: MechPartMaterial.Armor,
});

describe('omittedParts memo', () => {
  const base: readonly IMechPart[] = [
    part('torso', SectionId.CENTER_TORSO),
    part('bicep-l', SectionId.LEFT_UPPER_ARM),
    part('forearm-l', SectionId.LEFT_FOREARM),
    part('hand-l', SectionId.LEFT_HAND),
    part('thigh-l', SectionId.LEFT_THIGH),
  ];

  it('returns the exact same reference when nothing is omitted or when called repeatedly with equal omitted sets', () => {
    expect(omittedParts(base, [])).toBe(base);

    const armOmitted = omittedSectionsForLocations(['left_arm']);
    const first = omittedParts(base, armOmitted);
    const second = omittedParts(base, [...armOmitted]);
    expect(first).toBe(second);
    expect(first.map((p) => p.id)).toEqual(['torso', 'thigh-l']);

    const armAndLeg = omittedSectionsForLocations(['left_arm', 'left_leg']);
    const third = omittedParts(base, armAndLeg);
    expect(third).not.toBe(first);
    expect(third.map((p) => p.id)).toEqual(['torso']);
    expect(omittedParts(base, [...armAndLeg])).toBe(third);
    // Earlier key stays memoised too.
    expect(omittedParts(base, armOmitted)).toBe(first);
  });
});

describe('BattleMiniatures reference stability and loadBattleParts sectionLoss bypass', () => {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const design = 'wasp-wsp-3s';
  const mount = 'trial-wasp-3s';
  const stock = service.getByIdSync(design, options)!;
  const rows = adaptUnitFromData(stock, options).weapons.map(
    ({ id, name, location, mountingArc }) => ({
      id,
      name,
      location,
      mountingArc,
    }),
  );

  const own: IMechToken = {
    unitType: TokenUnitType.Mech,
    unitId: 'own',
    side: GameSide.Player,
    name: 'Wasp',
    designation: 'P',
    position: { q: 1, r: 1 },
    facing: Facing.North,
    isDestroyed: false,
    isSelected: false,
    isValidTarget: false,
  };

  const baseRoster: IBattleRoster = {
    units: [
      {
        id: 'own',
        side: GameSide.Player,
        unitRef: design,
        tonnage: stock.tonnage,
      },
    ],
    playerSide: GameSide.Player,
    fogOfWar: false,
    weapons: { own: rows },
  };

  beforeAll(() => {
    const resolvers = createBodyResolver({
      load: async () => service.getIndexSync(options),
    });
    jest.mocked(resolveBody).mockImplementation(resolvers.resolveBody);
    jest
      .mocked(resolveCustomBody)
      .mockImplementation(resolvers.resolveCustomBody);
  });

  beforeEach(() => {
    jest.mocked(loadModel).mockClear();
  });

  it('bypasses print and mount model loads when sectionLoss is set and returns section-tagged procedural parts', async () => {
    const signal = new AbortController().signal;
    const choices = new Map([[design, mount]]);
    const [damaged] = displayModels(
      [own],
      { ...baseRoster, destroyedLocations: { own: ['left_leg'] } },
      choices,
    );
    expect(damaged).toBeDefined();
    expect(damaged!.request.sectionLoss).toBe(true);
    expect(damaged!.omitted).toEqual(omittedSectionsForLocations(['left_leg']));

    const parts = await loadBattleParts(damaged!.request, signal);
    expect(loadModel).not.toHaveBeenCalled();
    expect(parts?.length).toBeGreaterThan(0);
    expect(parts!.every((p) => p.assetId === undefined)).toBe(true);

    const filtered = omittedParts(parts!, damaged!.omitted);
    expect(filtered.length).toBeLessThan(parts!.length);
    expect(
      filtered.some(
        (p) =>
          p.section === SectionId.LEFT_THIGH ||
          p.section === SectionId.LEFT_SHIN ||
          p.section === SectionId.LEFT_FOOT,
      ),
    ).toBe(false);
  });

  it('keeps the filtered parts reference stable across re-renders and updates sections without refetching on additional hits', async () => {
    const seen: (readonly IMechPart[] | undefined)[] = [];
    function Capture() {
      const models = useBattleMiniatures();
      const mini: IBattleMiniature | undefined = models.get('own');
      seen.push(mini?.parts);
      return null;
    }

    const roster1: IBattleRoster = {
      ...baseRoster,
      destroyedLocations: { own: ['left_arm'] },
    };
    const { rerender } = render(
      <BattleMiniatures roster={roster1} tokens={[own]}>
        <Capture />
      </BattleMiniatures>,
    );

    await waitFor(() =>
      expect(seen.some((p) => p !== undefined && p.length > 0)).toBe(true),
    );
    const afterArm = seen.at(-1)!;
    expect(afterArm.some((p) => p.section === SectionId.LEFT_UPPER_ARM)).toBe(
      false,
    );
    expect(afterArm.some((p) => p.section === SectionId.LEFT_THIGH)).toBe(true);

    // Re-render with a new roster object carrying the same destroyedLocations.
    rerender(
      <BattleMiniatures
        roster={{ ...baseRoster, destroyedLocations: { own: ['left_arm'] } }}
        tokens={[{ ...own, isSelected: true }]}
      >
        <Capture />
      </BattleMiniatures>,
    );
    expect(seen.at(-1)).toBe(afterArm);

    // Second hit (left_leg) keeps the same load key (sectionLoss: true) and updates parts synchronously.
    rerender(
      <BattleMiniatures
        roster={{
          ...baseRoster,
          destroyedLocations: { own: ['left_arm', 'left_leg'] },
        }}
        tokens={[own]}
      >
        <Capture />
      </BattleMiniatures>,
    );
    const afterLeg = seen.at(-1)!;
    expect(afterLeg).not.toBe(afterArm);
    expect(afterLeg.some((p) => p.section === SectionId.LEFT_THIGH)).toBe(
      false,
    );
    expect(loadModel).not.toHaveBeenCalled();
  });
});
