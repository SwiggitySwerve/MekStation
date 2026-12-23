/**
 * The miniature tools use the app's own geometry, not a copy of it: each tool
 * export here is the very object the app exports (AGENTS.md invariant 1).
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { encodeMiniature } from '@/components/gameplay/miniatureAssets/encode';
import { firstHit } from '@/components/gameplay/miniatureAssets/firstHit';
import {
  linearChannel,
  SRGB_TO_LINEAR,
} from '@/components/gameplay/miniatureAssets/srgbLinear';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  SCULPT_DETAIL,
  sculpt,
  surfaces,
  transform,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  isModuleStyle,
  MODULE_REVISION,
  MODULE_STYLES,
  sculptModule,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  IDENTITY_FRAME,
  applyFrame,
  childToBody,
  composeFrames,
  cross,
  determinant,
  frameErrors,
  frameFromMatrix,
  invertFrame,
  moduleToParent,
  rotateDirection,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  liveEdges,
  loopArea,
  planeFrame,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import * as toolEncode from '../encode';
import * as barrelSections from '../gallery/barrelSections';
import * as contract from '../mounts/contract';
import * as scriptGeometry from '../mounts/geometry';
import * as trimCap from '../mounts/trimCap';
import * as scriptWeapons from '../mounts/weapons';
import * as toolSrgb from '../srgbLinear';

describe('encoder, sRGB table and first hit', () => {
  it('are the app owners re-exported by the tools', () => {
    expect(toolEncode.encodeMiniature).toBe(encodeMiniature);
    expect(toolSrgb.linearChannel).toBe(linearChannel);
    expect(toolSrgb.SRGB_TO_LINEAR).toBe(SRGB_TO_LINEAR);
    expect(barrelSections.firstHit).toBe(firstHit);
  });
});

describe('surfaces', () => {
  it('is the single owner re-exported by scripts/miniatures/mounts/geometry.ts', () => {
    expect(scriptGeometry.merge).toBe(merge);
    expect(scriptGeometry.surfaceDigest).toBe(surfaceDigest);
  });
});

describe('weaponGeometry single-owner exports and transformByFrame', () => {
  it('re-exports identical functions from scripts/miniatures/mounts/geometry and mounts/weapons (Invariant 1)', () => {
    expect(scriptGeometry.sculpt).toBe(sculpt);
    expect(scriptGeometry.surfaces).toBe(surfaces);
    expect(scriptGeometry.transform).toBe(transform);
    expect(scriptGeometry.MountLevel).toBe(MountLevel);
    expect(scriptGeometry.LEVELS).toBe(LEVELS);
    expect(scriptGeometry.SCULPT_DETAIL).toBe(SCULPT_DETAIL);
    expect(scriptWeapons.MODULE_STYLES).toBe(MODULE_STYLES);
    expect(scriptWeapons.MODULE_REVISION).toBe(MODULE_REVISION);
    expect(scriptWeapons.isModuleStyle).toBe(isModuleStyle);
    expect(scriptWeapons.sculptModule).toBe(sculptModule);
  });
});

describe('frames', () => {
  it('is the single owner re-exported by scripts/miniatures/mounts/contract.ts', () => {
    expect(contract.IDENTITY_FRAME).toBe(IDENTITY_FRAME);
    expect(contract.cross).toBe(cross);
    expect(contract.rotation).toBe(rotation);
    expect(contract.determinant).toBe(determinant);
    expect(contract.frameErrors).toBe(frameErrors);
    expect(contract.frameFromMatrix).toBe(frameFromMatrix);
    expect(contract.applyFrame).toBe(applyFrame);
    expect(contract.rotateDirection).toBe(rotateDirection);
    expect(contract.composeFrames).toBe(composeFrames);
    expect(contract.invertFrame).toBe(invertFrame);
    expect(contract.moduleToParent).toBe(moduleToParent);
    expect(contract.childToBody).toBe(childToBody);
  });
});

describe('planarClip', () => {
  it('is the single owner reused by scripts/miniatures/mounts/trimCap.ts', () => {
    expect(trimCap.loopArea).toBe(loopArea);
    expect(trimCap.liveEdges).toBe(liveEdges);
    expect(trimCap.planeFrame([1, 2, 3], [0, 1, 0])).toEqual(
      planeFrame([1, 2, 3], [0, 1, 0]),
    );
  });
});
