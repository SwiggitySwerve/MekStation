/** @spec openspec/specs/game-session-management/spec.md */
import { nameEchoesUnitIdentity } from '../unitIdentityName';

const UNIT = { id: 'unit-p1', unitRef: 'locust-lct-1v' };

describe('nameEchoesUnitIdentity', () => {
  it('matches a name equal to the unitRef', () => {
    expect(nameEchoesUnitIdentity({ ...UNIT, name: 'locust-lct-1v' })).toBe(
      true,
    );
  });

  it('matches a name equal to the game-instance id', () => {
    expect(nameEchoesUnitIdentity({ ...UNIT, name: 'unit-p1' })).toBe(true);
  });

  it('rejects any other name, including near misses', () => {
    expect(nameEchoesUnitIdentity({ ...UNIT, name: 'MechWarrior 1' })).toBe(
      false,
    );
    expect(nameEchoesUnitIdentity({ ...UNIT, name: 'Locust-LCT-1V' })).toBe(
      false,
    );
    expect(nameEchoesUnitIdentity({ ...UNIT, name: 'unit-p1 ' })).toBe(false);
    expect(nameEchoesUnitIdentity({ ...UNIT, name: '' })).toBe(false);
  });
});
