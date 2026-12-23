/**
 * The WSP-1L left-shin SRM 2 clearance has one owner, `bodyCuts.json`: the
 * committed table carries it and custom assembly seats the rack there.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { HardpointAnchorKind } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { weaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { readBodyRecipes } from '../mounts/bodies';
import { LEVELS } from '../mounts/geometry';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readSeatSections,
  type IBodyCutConfig,
} from '../mounts/hardpoints';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 20;

const id = 'wasp-wsp-1l';
const style = 'missile.srm.s1.r2';
const recipes = readBodyRecipes();
const cuts = readBodyCuts();
const shipped = PREPARED_HARDPOINTS.table(id)!;

const build = (slotClearances: IBodyCutConfig['slotClearances']) =>
  buildPreparedHardpointTables(recipes, readSeatSections(), {
    ...cuts,
    [id]: { ...cuts[id], slotClearances },
  }).find((t) => t.chassisId === id)!;
const reviewed = build([]);
const shinOf = (table: typeof shipped) =>
  table.hardpoints.find((s) => s.id === 'left-shin')!;
const rackOf = (table: typeof shipped) =>
  weaponLayout(shinOf(table).weaponLayouts, [style])!.slots[0];

it('moves only the SRM 2 rack of the committed left shin along its local Z', () => {
  const before = rackOf(reviewed).frame.origin;
  const after = rackOf(shipped).frame.origin;
  expect(before[2]).toBeCloseTo(-0.3, 10);
  expect(after).toEqual([before[0], before[1], before[2] + 0.2]);

  const expected = JSON.parse(JSON.stringify(reviewed)) as typeof shipped;
  (rackOf(expected).frame.origin as unknown as number[])[2] = after[2];
  expect(JSON.parse(JSON.stringify(shipped))).toEqual(expected);
});

it.each(LEVELS)(
  'assembles the %s rack outward with the rolled socket, keeping reach and height',
  (level) => {
    const bounds = (table: typeof shipped) => {
      const { surfaces, placements } = assembleCustomMount({
        tonnage: TONNAGE,
        assetId: id,
        level,
        bodySurfaces: [],
        table: { ...table, hardpoints: [shinOf(table)] },
        loadout: [
          {
            location: MechLocation.LEFT_LEG,
            name: 'SRM 2',
            equipmentId: 'srm-2',
            instanceId: 'rack',
          },
        ],
      });
      expect(placements.map((p) => p.style)).toEqual([style]);
      return groupBounds(surfaces, shinOf(table).group);
    };
    const { anchor } = shinOf(shipped);
    if (anchor.kind !== HardpointAnchorKind.SEAT) throw Error(anchor.kind);
    const initial = bounds(reviewed);
    const final = bounds(shipped);
    for (const edge of ['lo', 'hi'] as const) {
      expect(final[edge][0] - initial[edge][0]).toBeCloseTo(
        -0.2 * anchor.rest.scale,
        5,
      );
      expect(final[edge].slice(1)).toEqual(initial[edge].slice(1));
    }
  },
);

it.each([
  ['a missing seat', 'left-ankle', style, /left-ankle.*wasp-wsp-1l/],
  ['a seat without brackets', 'right-elbow', style, /right-elbow.*wasp-wsp-1l/],
  [
    'a missing rack',
    'left-shin',
    'missile.srm.s1.r4',
    /missile\.srm\.s1\.r4.*left-shin.*wasp-wsp-1l/,
  ],
] as const)('rejects a clearance for %s', (_, seat, rack, message) => {
  expect(() => build([{ seat, style: rack, z: 0.2 }])).toThrow(
    new RegExp('slotClearances.*' + message.source),
  );
});

it('rejects a clearance without a finite distance', () => {
  expect(() => build([{ seat: 'left-shin', style, z: Number.NaN }])).toThrow(
    /Invalid bodyCuts\.json slotClearances.*wasp-wsp-1l/,
  );
});
