/**
 * Library saves key the critical grid by MechLocation values ("Left Arm",
 * CustomUnitSerializer.serializeCriticalSlots); catalog files use LEFT_ARM.
 * The MTF writer must place both, or a saved design exports an empty grid.
 *
 * @spec openspec/specs/serialization-formats/spec.md
 */

jest.unmock('@/services/conversion/MTFExportService');
jest.unmock('@/services/conversion/MTFParserService');

import { MTFExportService } from '@/services/conversion/MTFExportService';
import { MTFParserService } from '@/services/conversion/MTFParserService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { createMinimalUnit } from './MTFExportService.test-helpers';

const exporter = new MTFExportService();

function withDisplayKeys(
  slots: Record<string, (string | null)[]>,
): Record<string, (string | null)[]> {
  return Object.fromEntries(
    Object.entries(slots).map(([key, cells]) => [
      MechLocation[key as keyof typeof MechLocation],
      cells,
    ]),
  );
}

it('writes a grid keyed by MechLocation values exactly as the LEFT_ARM-keyed grid', () => {
  const base = createMinimalUnit();
  const catalog = createMinimalUnit({
    criticalSlots: {
      ...base.criticalSlots,
      LEFT_ARM: [
        'Shoulder',
        'Upper Arm Actuator',
        'Lower Arm Actuator',
        'Hand Actuator',
        'Medium Laser',
      ],
    },
  });
  const saved = createMinimalUnit({
    criticalSlots: withDisplayKeys(catalog.criticalSlots),
  });
  expect(Object.keys(saved.criticalSlots)).toContain('Left Arm');

  const fromSaved = exporter.export(saved);
  expect(fromSaved.content).toBe(exporter.export(catalog).content);

  const parsed = new MTFParserService().parse(fromSaved.content ?? '');
  expect(parsed.unit?.criticalSlots.LEFT_ARM?.slice(0, 5)).toEqual([
    'Shoulder',
    'Upper Arm Actuator',
    'Lower Arm Actuator',
    'Hand Actuator',
    'Medium Laser',
  ]);
});

it('writes quad display keys to their MTF legs', () => {
  const quad = createMinimalUnit({
    configuration: 'QUAD',
    criticalSlots: {
      'Front Left Leg': ['Hip', 'Upper Leg Actuator'],
      'Rear Right Leg': ['Hip', 'Foot Actuator'],
    },
  });
  const content = exporter.export(quad).content ?? '';
  expect(content).toContain('Front Left Leg:\nHip\nUpper Leg Actuator\n');
  expect(content).toContain('Rear Right Leg:\nHip\nFoot Actuator\n');
});
