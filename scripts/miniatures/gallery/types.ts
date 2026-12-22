/**
 * Inputs for measuring a converted artist miniature. Each detail level has
 * its own vertex and triangle indices but uses the same model coordinates.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { ITrimCut, ITrimPlane } from '../mounts/trimTypes';
import type { IBarrelAxis } from './barrelAxis';
import type { ICappedRack } from './cappedRack';
import type { ILauncherOutline } from './launcherOutline';
import type { shellWitness } from './stripShellGeometry';
import type { ITwinMortarFrame } from './twinMortar';

export interface IGalleryGeometry {
  readonly configuration: MechConfiguration;
  readonly sections: readonly SectionId[];
  readonly rigid: boolean;
  /** Rear-facing weapons sometimes occupy locations without rear armor. */
  readonly rearLocations?: readonly MechLocation[];
  /** Height percentages from the selected artist print's conversion recipe. */
  readonly waist: number;
  readonly cockpit: readonly [number, number, number, number, number];
}

export interface IRemoval {
  /** Available height over the lens axis on a reduced roof sleeve. */
  readonly boardRoof?: {
    readonly clearance: number;
    readonly style: ModuleStyle;
  };
  /** Widest replacement scale the measured spacing of adjacent plugs allows. */
  readonly maxPlugScale?: number;
  /** Observed transverse floor radius shared by a paired stepped launcher. */
  readonly steppedRadius?: number;
  /** Common upward correction of the lower fitted row in model units. */
  readonly roofRowLift?: number;
  /** Number of armor edges split to restore traced launcher clearance. */
  readonly restoredEdges?: number;
  /** Replacement optics lying behind a measured raised armor lip. */
  readonly opticRim?: {
    readonly extension: number;
    readonly styles: readonly ModuleStyle[];
  };
  /** Board simplification collapsed the receiver opening around the wrist lens. */
  readonly wristRepair?: {
    readonly removedTriangles: number;
    readonly capTriangles: number;
  };
  /** Position in the stock assignment order for a bank on this location and facing. */
  readonly stockSocketOrder?: 1 | 2;
  /** Preview only. The board shaft confirms the pose but lacks an exact rim. */
  readonly flankEstimate?: IBarrelAxis;
  /** Independent side-mounted leg racks with a common clear ray in every bore. */
  readonly legCassette?: true;
  /** A separate hooked strut joined this gun to the paired laser housing. */
  readonly bracedPpc?: true;
  /** One of two measured lenses flanking a center launcher on a common casting. */
  readonly besideRack?: true;
  /** Member of a verified vertical pair on a three-laser arm. */
  readonly stackedLens?: true;
  /** A stepped three-gun torso array confirmed on both artist meshes. */
  readonly stackedGun?: true;
  /** One of two staggered lenses seated in the same weapon forearm. */
  readonly steppedLens?: true;
  /** Axial displacement of the board housing relative to its studio lens. */
  readonly coverShift?: number;
  readonly location: MechLocation;
  readonly rear: boolean;
  /** Point on the remaining mounting surface, in model coordinates. */
  readonly center: FrameVec3;
  readonly width: number;
  readonly height: number;
  /** Number of distinct wells found on an identified launcher plate. */
  readonly openings?: number;
  /** Recesses in a gun sleeve that differ from the replacement muzzle. */
  readonly sleeveWells?: number;
  /** Exposure along the front/rear projection from armor to the original tip. */
  readonly reach?: number;
  /** Measured mouth of a separate launcher insert, in model space. */
  readonly face?: ILauncherOutline;
  /** Forward displacement of the paired insert to clear a retained lip, in model units. */
  readonly launcherLift?: number;
  /** Observed bores of a painted panel retained beneath a thin replacement. */
  readonly cappedRack?: ICappedRack;
  /** A measured muzzle, bore direction and support, before replacement. */
  readonly axis?: IBarrelAxis;
  /** A simplified closed end can corroborate an independently measured muzzle. */
  readonly supportAxis?: IBarrelAxis;
  /** Width and tip for an estimated fit after a shared bracket clears.
   * A single shaft cannot tell us where to aim its sibling loadouts. */
  readonly sharedMuzzle?: Pick<IBarrelAxis, 'width' | 'height'> & {
    readonly tip: FrameVec3;
  };
  /** Two independent mortar mouths on a common angled receiver. */
  readonly twin?: ITwinMortarFrame;
  /** Exact selection on this source mesh, for a single stock occupant. */
  readonly stockPiece?: { readonly style: ModuleStyle } & (
    | {
        readonly cut: ITrimCut;
        /** The cut separates the casing. These whole shells leave inside it. */
        readonly shroud?: {
          readonly carrier: ReturnType<typeof shellWitness>;
          readonly inserts: readonly ReturnType<typeof shellWitness>[];
        };
      }
    | {
        readonly shells: readonly ReturnType<typeof shellWitness>[];
        /** Outward normal of a solid, flush-mounted defensive pod. No bore. */
        readonly closedPod?: FrameVec3;
        /** Split intersecting receivers behind distinct mouths. Only the first shell is a casing. */
        readonly casingCuts?: readonly ITrimPlane[];
      }
  );
  /** A shared housing size alone gives no aim. A twin needs two measured mouths. */
  readonly envelope?: Pick<IBarrelAxis, 'width' | 'height' | 'reach'> & {
    readonly twin?: ITwinMortarFrame;
  };
  readonly removedTriangles: number;
  /** Portion of the removed barrel found on the other side of the waist. */
  readonly waistTriangles?: number;
  readonly capTriangles: number;
  readonly kind: 'shell' | 'trim' | 'wells';
}

export interface IStripResult {
  /** Preview size only. No left torso removal, location or axis is inferred. */
  readonly estimatedLeftLaserSize?: Pick<
    IBarrelAxis,
    'width' | 'height' | 'reach'
  >;
  readonly surfaces: readonly IMiniatureSurface[];
  readonly removals: readonly IRemoval[];
  readonly warnings: readonly string[];
}
