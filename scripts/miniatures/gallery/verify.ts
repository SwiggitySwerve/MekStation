/**
 * Cross-check candidate placements from the runtime assembler against the
 * requested exterior equipment. No inspection here approves a gallery model.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { showsSplit } from '@/components/gameplay/miniatureAssets/gunBanks';
import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  HardpointFacing,
  needsEmptyCover,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { effectiveSection } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IArtistStock } from './stockPieces';

import { assembleCustomMount } from '../meshMemory';
import { attachTools, type HeldAssemblies } from './heldAssembly';
import { createClearanceCheck } from './verifyClearance';
import { verifySections } from './verifySections';

interface IGalleryVerifier {
  checkLoadout(
    loadout: readonly IMiniatureMount[],
    candidateTable?: IChassisHardpointTable,
  ): string[];
  checkSections(candidateTable?: IChassisHardpointTable): string[];
}

export function createGalleryVerifier(
  body: readonly IMiniatureSurface[],
  table: IChassisHardpointTable,
  level: MountLevel,
  tonnage: number,
  resolveHardware?: IArtistStock['hardware'],
  held?: HeldAssemblies,
): IGalleryVerifier {
  const sizing = { tonnage, chassisId: table.chassisId };
  const clearance = createClearanceCheck(body, level, sizing, resolveHardware);

  function checkLoadout(
    loadout: readonly IMiniatureMount[],
    candidateTable = table,
  ): string[] {
    const primary = customMountSeats(candidateTable);
    const seats = new Map(primary.map((s) => [s.id, s]));
    const errors = new Set<string>();
    const weapons = new Map<
      string,
      { mount: IMiniatureMount; style: ModuleStyle }
    >();
    for (const mount of loadout) {
      const style = weaponModuleStyle(mount);
      if (!style) continue;
      if (weapons.has(mount.instanceId))
        errors.add('duplicate:' + mount.instanceId);
      weapons.set(mount.instanceId, { mount, style });
    }

    const { placements, emptyCovers, surfaces } = assembleCustomMount(
      {
        bodySurfaces: body,
        assetId: candidateTable.chassisId,
        table: candidateTable,
        level,
        loadout,
        tonnage,
      },
      resolveHardware,
    );
    const seen = new Set<string>();
    const bySeat = new Map<string, ModuleStyle[]>();
    for (const { instanceId, hardpointId, section, style } of placements) {
      const seat = seats.get(hardpointId);
      const expected = weapons.get(instanceId);
      if (seen.has(instanceId)) errors.add('duplicate:' + instanceId);
      seen.add(instanceId);
      const label = instanceId + '@' + hardpointId;
      if (
        !expected ||
        !seat ||
        (seat.location !== expected.mount.location &&
          !showsSplit(seat, expected.mount)) ||
        style !== expected.style ||
        section !== effectiveSection(seat.section, seat.location)
      ) {
        errors.add('placement:' + label);
        continue;
      }
      const rear = Boolean(expected.mount.isRearMounted);
      if (
        (seat.facing === HardpointFacing.REAR) !== rear ||
        (rear ? -1 : 1) * seat.anchor.rest.forward[1] <= 0
      )
        errors.add('facing:' + label);
      const styles = bySeat.get(hardpointId) ?? [];
      styles.push(style);
      bySeat.set(hardpointId, styles);
    }
    for (const instanceId of weapons.keys())
      if (!seen.has(instanceId)) errors.add('missing:' + instanceId);
    const covers = new Set(emptyCovers);
    for (const seat of primary) {
      const required = needsEmptyCover(seat) && !bySeat.has(seat.id);
      if (required !== covers.has(seat.id)) errors.add('cover:' + seat.id);
      if (required) bySeat.set(seat.id, []);
    }
    for (const id of emptyCovers) if (!seats.has(id)) errors.add('cover:' + id);

    const sizingAt = placedSizing(primary, placements, sizing);
    const hardware = primary.flatMap((seat) => {
      const styles = bySeat.get(seat.id);
      return styles ? [{ seat, styles, sizing: sizingAt(seat) }] : [];
    });
    const full = held ? attachTools(surfaces, held) : surfaces;
    for (const issue of clearance.check(hardware, full, held))
      errors.add(issue);
    return Array.from(errors, (issue) => issue.replace(/[\r\n]/g, ' '));
  }

  return {
    checkLoadout,
    checkSections: (candidateTable = table): string[] =>
      verifySections(
        body,
        candidateTable,
        customMountSeats(candidateTable),
        level,
        clearance,
      ),
  };
}
