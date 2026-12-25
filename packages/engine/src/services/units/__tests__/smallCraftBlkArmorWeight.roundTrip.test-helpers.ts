import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { PINNED_BLKS } from '@/services/units/unitLoaderService/__tests__/aerospaceNumericRoundTrip.fixtures';
import { type AerospaceDefinition } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';

import legalityFixtures from '../handlers/__tests__/fixtures/source-load-legality.json';

export const parser = new BlkParserService();
export const blkExporter = getBlkExportService();

export const RAW_DRAGONSTAR = PINNED_BLKS.dragonstar3060.content;
export const RAW_INTREPID = PINNED_BLKS.intrepid2331.content;
export const RAW_AHAB = PINNED_BLKS.ahab443.content;
export const RAW_KING_KARNOV = PINNED_BLKS.kingKarnovKc6.content;
export const RAW_BUS = legalityFixtures.nativeValidity.rows.find((row) =>
  row.path.endsWith('/Bus S-7AC.blk'),
)!.content;

export const RAW_CONV_FIGHTER = `<BlockVersion>
1
</BlockVersion>
<Version>
MAM0
</Version>
<UnitType>
ConvFighter
</UnitType>
<Name>
Probe ConvFighter
</Name>
<Model>
CF-1
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<Tonnage>
30
</Tonnage>
<SafeThrust>
5
</SafeThrust>
<engine_type>
1
</engine_type>
<heatsinks>
0
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
160
</fuel>
<armor_type>
0
</armor_type>
<armor_tech_level>
1
</armor_tech_level>
<armor>
10
6
6
8
</armor>
<Nose Equipment>
ISMachineGun
</Nose Equipment>`;

export function appendArmorWeightTag(blk: string, value: string): string {
  return `${blk.trimEnd()}\n\n<armorWeight>\n${value}\n</armorWeight>\n`;
}

export function replaceTag(blk: string, tag: string, value: string): string {
  return blk.replace(
    new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, 'i'),
    `<${tag}>\n${value}\n</${tag}>`,
  );
}

export function stripTransientFields(raw: unknown): AerospaceDefinition {
  const cloned = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  delete cloned.blkSource;
  delete cloned.aerospaceEditor;
  const parsed = UnitContract.parse(cloned);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error('Expected aerospace contract definition');
  }
  return parsed;
}

export async function importPortableAerospace(
  blk: string,
): Promise<AerospaceDefinition> {
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${JSON.stringify(imported.error)}`,
    );
  }
  return stripTransientFields(imported.data.definition);
}

export function parseBlkOrThrow(blk: string) {
  const parsed = parser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}
