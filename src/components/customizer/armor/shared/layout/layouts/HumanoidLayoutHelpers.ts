import { MechLocation } from '@/types/construction';

import type {
  AnchorPoint,
  AnchorPosition,
  EdgeName,
  LayoutConstraint,
  LayoutStyle,
  MechLayoutConfig,
  PartReference,
  PartDefinition,
} from '../LayoutTypes';

import { RECTANGULAR_PART_PATH } from './LayoutPathTemplates';

interface RectangularPartInput {
  id: MechLocation;
  baseWidth: number;
  baseHeight: number;
  anchors: AnchorPoint[];
  isRoot?: boolean;
}

interface PathPartInput extends RectangularPartInput {
  pathTemplate: string;
}

interface LayoutInput {
  id: string;
  name: string;
  style: LayoutStyle;
  parts: PartDefinition[];
  constraints: LayoutConstraint[];
  minGap: number;
}

export function offsetAnchor(
  id: string,
  position: AnchorPosition,
): AnchorPoint {
  return { id, position, offset: { x: 0, y: 0 } };
}

export function edgeAnchor(
  id: string,
  position: AnchorPosition,
  edge: EdgeName,
  at: number,
): AnchorPoint {
  return { id, position, edgePosition: { edge, at } };
}

export function rectangularPart(input: RectangularPartInput): PartDefinition {
  return pathPart({ ...input, pathTemplate: RECTANGULAR_PART_PATH });
}

export function pathPart({
  id,
  baseWidth,
  baseHeight,
  anchors,
  pathTemplate,
  isRoot,
}: PathPartInput): PartDefinition {
  return {
    id,
    baseWidth,
    baseHeight,
    shape: 'path',
    anchors,
    pathTemplate,
    ...(isRoot ? { isRoot: true } : {}),
  };
}

export function resizePart(
  part: PartDefinition,
  baseWidth: number,
  baseHeight: number,
): PartDefinition {
  return { ...part, baseWidth, baseHeight };
}

export function connectAnchors(
  id: string,
  source: Required<Pick<PartReference, 'part' | 'anchor'>>,
  target: Required<Pick<PartReference, 'part' | 'anchor'>>,
  gap: number,
  priority: number,
): LayoutConstraint {
  return {
    id,
    type: 'anchor-to-anchor',
    source,
    target,
    gap,
    priority,
  };
}

export function layoutConfig({
  id,
  name,
  style,
  parts,
  constraints,
  minGap,
}: LayoutInput): MechLayoutConfig {
  return {
    id,
    name,
    style,
    parts,
    constraints,
    padding: 10,
    minGap,
    scale: 1,
  };
}

/** How the head and side torsos join the center torso, in fresh records. */
export function headAndTorsoJoints(): LayoutConstraint[] {
  return [
    // Head connects to center torso neck
    connectAnchors(
      'head-to-neck',
      { part: MechLocation.HEAD, anchor: 'bottom' },
      { part: MechLocation.CENTER_TORSO, anchor: 'neck' },
      5,
      100,
    ),

    // Left torso flanks center torso on the left
    connectAnchors(
      'left-torso-to-center',
      { part: MechLocation.LEFT_TORSO, anchor: 'inner' },
      { part: MechLocation.CENTER_TORSO, anchor: 'left_side' },
      0,
      90,
    ),

    // Right torso flanks center torso on the right
    connectAnchors(
      'right-torso-to-center',
      { part: MechLocation.RIGHT_TORSO, anchor: 'inner' },
      { part: MechLocation.CENTER_TORSO, anchor: 'right_side' },
      0,
      90,
    ),
  ];
}
