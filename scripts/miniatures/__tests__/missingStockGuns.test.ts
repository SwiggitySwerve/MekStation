/**
 * Compares the committed list of missing stock guns with the real designs of
 * the released bodies, nothing mocked. A new gap and a listed gap that is gone
 * both fail. `weaponSizeCheck.test.ts` covers the rules of the check itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { main } from '../weaponSizeCheck';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('finds exactly the listed gaps on the released bodies', async () => {
  let output = '';
  const write = jest
    .spyOn(process.stdout, 'write')
    .mockImplementation((text) => {
      output += String(text);
      return true;
    });
  const before = process.exitCode;
  process.exitCode = 0;
  try {
    await main([]);
    // The last line counts the failures; the lines above it name them.
    expect(output).toMatch(
      /weapon size check: [1-9]\d* stock variants, 0 failing, 0 failures/,
    );
    expect(process.exitCode).toBe(0);
  } finally {
    process.exitCode = before;
    write.mockRestore();
  }
});
