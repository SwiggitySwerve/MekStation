import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';

import { computeSupportVehicleWeight } from '../supportWeight';
import fixture from './supportMiscMasses.pinned.json';

export { fixture };
export type MiscMassRow = (typeof fixture.rows)[number];

const LOCATIONS = ['Body', 'Front', 'Right', 'Left', 'Rear', 'Turret'];

/** A row replaces every equipment block of its base (unlisted blocks are emptied). */
export function blk(row: MiscMassRow): string {
  let text = fixture.bases[row.base as keyof typeof fixture.bases];
  const blocks = row.blocks as Record<string, string[]>;
  for (const loc of LOCATIONS) {
    const body = (blocks[loc] ?? []).map((item) => `${item}\n`).join('');
    const block = `<${loc} Equipment>\n${body}</${loc} Equipment>`;
    const present = new RegExp(
      `<${loc} Equipment>\\n[\\s\\S]*?</${loc} Equipment>`,
    );
    if (present.test(text)) text = text.replace(present, block);
    else if (body)
      text = text.replace(
        '</Body Equipment>\n',
        `</Body Equipment>\n\n${block}\n`,
      );
  }
  return text;
}

const handler = new SupportVehicleUnitHandler();
export function unitFromBlk(content: string, label = 'BLK') {
  const parsed = new BlkParserService().parse(content);
  if (!parsed.success) throw new Error(`parse ${label}`);
  const result = handler.parse(parsed.data.document);
  if (!result.success) throw new Error(`handler ${label}`);
  return result.data.unit;
}

// The handler's own wiring: the service-built registry lookup feeds the pure rule.
export function weighBlk(content: string, label?: string) {
  const unit = unitFromBlk(content, label);
  return computeSupportVehicleWeight(
    unit,
    createSupportRegistryMass(unit.techBase),
  );
}

export function weigh(row: MiscMassRow) {
  return weighBlk(blk(row), row.name);
}
