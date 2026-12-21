/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IWeaponLayout } from '../../miniatureHierarchy/weaponLayouts';

import {
  ChassisSource,
  isPrimarySeat,
} from '../../miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import { weaponLayout } from '../../miniatureHierarchy/weaponLayouts';
import { customMountSeats, seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const table = PREPARED_HARDPOINTS.table('wasp-wsp-1l')!;
const shin = table.hardpoints
  .filter(isPrimarySeat)
  .find((s) => s.id === 'left-shin')!;
const style = 'missile.srm.s1.r2';
const slot = weaponLayout(shin.weaponLayouts, [style])!.slots[0];
const applied = () => customMountSeats(table).find((s) => s.id === shin.id)!;

describe.each(LEVELS)('custom WSP-1A shin on %s', (level) => {
  it('moves only the SRM 2 outward with the rolled socket, retaining aim, depth and scale', () => {
    const source = JSON.stringify(table);
    const raw = seatHardware(shin, [style], level);
    const fitted = seatHardware(applied(), [style], level);
    const before = raw.slotFrames![0];
    const after = fitted.slotFrames![0];
    const shift = -0.2 * shin.anchor.rest.scale;
    expect(after.origin[0] - before.origin[0]).toBeCloseTo(shift, 10);
    expect(after).toEqual({
      ...before,
      origin: [after.origin[0], before.origin[1], before.origin[2]],
    });
    const initial = groupBounds(raw.weapons[0], shin.group);
    const final = groupBounds(fitted.weapons[0], shin.group);
    for (const edge of ['lo', 'hi'] as const) {
      expect(final[edge][0] - initial[edge][0]).toBeCloseTo(shift, 5);
      expect(final[edge].slice(1)).toEqual(initial[edge].slice(1));
    }
    expect(seatHardware(applied(), [style], level).slotFrames).toEqual(
      fitted.slotFrames,
    );
    expect(JSON.stringify(table)).toBe(source);
  });

  it('keeps the other shin hardware, empty seat and right elbow unchanged', () => {
    for (const styles of [
      [],
      ['flamer.s1'],
      ['laser.s1', 'laser.s1'],
      [style, style],
    ] as const) {
      const hash = (seat: typeof shin) => {
        const h = seatHardware(seat, styles, level);
        return surfaceDigest([...h.supports, ...h.weapons.flat()]);
      };
      expect(hash(applied())).toBe(hash(shin));
    }
    const elbow = table.hardpoints.find((s) => s.id === 'right-elbow')!;
    expect(customMountSeats(table).find((s) => s.id === elbow.id)).toBe(elbow);
  });
});

it('requires the measured prepared body, shin and detached single rack pose', () => {
  const seat = { ...shin, weaponLayouts: [{ slots: [slot] }] };
  const same = (s: typeof shin) => {
    expect(customMountSeats({ ...table, hardpoints: [s] })[0]).toBe(s);
  };
  for (const other of [
    { chassisId: 'another-wasp' },
    { source: ChassisSource.GALLERY_CANDIDATE },
  ]) {
    expect(
      customMountSeats({ ...table, ...other, hardpoints: [seat] })[0],
    ).toBe(seat);
  }
  same({ ...seat, id: 'right-shin' });
  same({
    ...seat,
    anchor: { ...seat.anchor, rest: { ...seat.anchor.rest, scale: 1 } },
  });
  const layout = (l: IWeaponLayout) => same({ ...seat, weaponLayouts: [l] });
  layout({ slots: [slot, slot] });
  layout({ slots: [{ ...slot, style: 'missile.srm.s1.r4' }] });
  layout({
    slots: [{ ...slot, plate: { width: 2, height: 1, columns: 2, front: 1 } }],
  });
  for (const frame of [
    { origin: [0.633, -0.2, -0.1] },
    { origin: [0.633, 0, -0.3] },
    { origin: [0, -0.2, -0.3] },
    { up: [1, 0, 0] },
    { forward: [1, 0, 0] },
    { scale: 1.01 },
  ] as const) {
    layout({ slots: [{ ...slot, frame: { ...slot.frame, ...frame } }] });
  }
});
