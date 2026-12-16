/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintMek.java:397-425,541-562,575-604,636-639.
 */
import {
  AssetLoadError,
  getMmDataAssetService,
} from '@/services/assets/MmDataAssetService';
import { ServiceError } from '@/services/common/errors';
import { logger } from '@/utils/logger';

import { SVG_NS } from './constants';
import { layoutPipsInGroup } from './pipEngine';

type Diagram = 'armor' | 'structure';

/** A rendering choice, scoped to one preview and its exports. */
export type BipedPipMode = 'published' | 'drawn';

interface ILocalPipPattern {
  readonly kind: Diagram;
  readonly id: string;
  readonly path: string;
  readonly count: number;
}

/** Interrupted transfers and non-SVG responses may recover on a fresh request. */
class UnreadablePatternResponse extends Error {}

/** A listed pattern must load completely. The parent already has the paper transform. */
export async function insertPipPattern(
  doc: Document,
  parent: Element,
  { kind, id, path, count }: ILocalPipPattern,
): Promise<void> {
  const group = doc.createElementNS(SVG_NS, 'g');
  group.setAttribute('id', id);
  group.setAttribute('class', `${kind}-pips`);
  try {
    await getMmDataAssetService().loadParsedSVG(path, (content) => {
      const svg = new DOMParser().parseFromString(content, 'image/svg+xml');
      const paths = svg.getElementsByTagNameNS(SVG_NS, 'path');
      if (
        svg.documentElement.localName !== 'svg' ||
        svg.documentElement.namespaceURI !== SVG_NS ||
        svg.querySelector('parsererror')
      ) {
        throw new UnreadablePatternResponse('Expected a complete SVG document');
      }
      if (paths.length !== count) {
        throw new Error(`Expected ${count} SVG paths, found ${paths.length}`);
      }
      // Copy only static path geometry and paint. Embedded elements, ids
      // and external references do not belong in the print document.
      for (const mark of paths) {
        const geometry = mark.getAttribute('d')?.trim();
        if (!geometry) throw new Error('Empty pip path');
        const pip = doc.createElementNS(SVG_NS, 'path');
        pip.setAttribute('d', geometry);
        pip.setAttribute('stroke', '#000000');
        pip.setAttribute(
          'fill',
          kind === 'armor' && mark.getAttribute('fill') === 'none'
            ? 'none'
            : '#FFFFFF',
        );
        for (const attr of ['stroke-width', 'stroke-miterlimit']) {
          const value = mark.getAttribute(attr);
          if (value && Number.isFinite(Number(value)) && Number(value) > 0)
            pip.setAttribute(attr, value);
        }
        for (const attr of ['clip-rule', 'fill-rule']) {
          if (mark.getAttribute(attr) === 'evenodd')
            pip.setAttribute(attr, 'evenodd');
        }
        group.appendChild(pip);
      }
    });
  } catch (cause) {
    const unavailable =
      cause instanceof AssetLoadError ||
      cause instanceof UnreadablePatternResponse;
    logger.warn(`Could not read ${kind} pattern ${path}`, cause);
    throw new ServiceError(
      unavailable
        ? `Could not load the ${kind} diagram.`
        : `Invalid ${kind} diagram.`,
      unavailable ? 'DIAGRAM_UNAVAILABLE' : 'DIAGRAM_INVALID',
      { diagram: kind, path, cause },
    );
  }
  parent.appendChild(group);
}

/** The template carries the geometry for every count without an individual pattern. */
export function drawBipedPips(
  doc: Document,
  kind: Diagram,
  groupId: string,
  count: number,
  rear = false,
): void {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(
      `Cannot draw ${kind} in ${groupId}. Use a whole number of points starting at zero.`,
    );
  }
  const region = doc.getElementById(groupId);
  if (region) {
    layoutPipsInGroup(doc, region, count, {
      fitBiped: true,
      className: `pip ${kind}${rear ? ' rear' : ''}`,
    });
    if (region.querySelectorAll(`circle.${kind}`).length === count) return;
  }
  throw new ServiceError(
    `Cannot draw ${kind} in ${groupId}. Check the record sheet template.`,
    'DIAGRAM_INVALID',
    { diagram: kind, groupId, count },
  );
}
