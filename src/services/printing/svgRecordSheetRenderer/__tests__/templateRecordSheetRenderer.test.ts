/**
 * Shared Template Record Sheet Renderer — unit tests.
 *
 * Covers `loadTemplate`, `applyBindings`, the off-screen mount/unmount
 * lifecycle, font-readiness gating, `applyPips`, and `getSVGString`.
 */

import {
  getMmDataAssetService,
  resetMmDataAssetService,
} from '@/services/assets/MmDataAssetService';

import {
  TemplateRecordSheetRenderer,
  type PipFill,
} from '../templateRecordSheetRenderer';

const mockFetch = jest.fn();
global.fetch = mockFetch;

/** A minimal canonical-shaped template with header text + a pip group. */
const TEMPLATE_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="576" height="756" viewBox="0 0 576 756">
  <text id="type"></text>
  <text id="tonnage"></text>
  <text id="bv"></text>
  <g id="armorPipsFR"><rect x="0" y="0" width="50" height="20"/></g>
</svg>`;

function mockTemplateResponse(svg: string) {
  mockFetch.mockResolvedValue({
    ok: true,
    text: () => Promise.resolve(svg),
    headers: new Headers({ 'content-type': 'image/svg+xml' }),
  });
}

/** Serve successive 200 bodies for one template path; config is absent. */
function mockTemplateBodies(path: string, bodies: readonly string[]) {
  let served = 0;
  mockFetch.mockImplementation(async (url: string) => {
    if (url !== path) return { ok: false, status: 404 };
    const body = bodies[Math.min(served++, bodies.length - 1)];
    return { ok: true, text: () => Promise.resolve(body) };
  });
}

function templateRequests(path: string): number {
  return mockFetch.mock.calls.filter(([url]) => url === path).length;
}

describe('TemplateRecordSheetRenderer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch.mockReset();
    // Reset the shared MmDataAssetService singleton so its template
    // cache does not leak between tests / suites.
    resetMmDataAssetService();
    document.body.innerHTML = '';
  });

  describe('loadTemplate', () => {
    it('fetches and parses a canonical template into a DOM document', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();

      await renderer.loadTemplate('/record-sheets/templates_us/x.svg');

      expect(mockFetch).toHaveBeenCalledWith(
        '/record-sheets/templates_us/x.svg',
      );
      expect(renderer.document.getElementById('type')).not.toBeNull();
      expect(renderer.root.tagName.toLowerCase()).toBe('svg');
    });

    it('clears only sample fields before binding and dates only the copyright span', async () => {
      mockTemplateResponse(`<svg xmlns="http://www.w3.org/2000/svg">
        <text id="driver"> Lorem Ipsum </text>
        <text id="engineType">Lorem Ipsum</text>
        <text id="crew">Pilot <tspan id="name">Lorem Ipsum</tspan></text>
        <text id="footer" transform="translate(11 22)"><tspan id="tspanCopyright">© %d</tspan><tspan> Legal</tspan></text>
        <text id="lifeBoatsEscapePods">Life Boats/Escape Pods: %d/%d</text>
        <text id="literal">Lorem Ipsum II</text>
      </svg>`);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');
      const value = (id: string) =>
        renderer.document.getElementById(id)?.textContent;
      expect(value('driver')).toBe('');
      expect(value('engineType')).toBe('');
      expect(value('crew')).toBe('Pilot ');
      expect(value('literal')).toBe('Lorem Ipsum II');
      expect(value('lifeBoatsEscapePods')).toBe(
        'Life Boats/Escape Pods: %d/%d',
      );
      expect(value('footer')).toBe(`© ${new Date().getFullYear()} Legal`);
      expect(
        renderer.root.querySelector('#footer')?.getAttribute('transform'),
      ).toBe('translate(11 22)');
      renderer.applyBindings({ name: 'Lorem Ipsum', driver: '100%d' });
      expect(value('crew')).toBe('Pilot Lorem Ipsum');
      expect(value('driver')).toBe('100%d');
    });

    it('throws when accessing document before a template is loaded', () => {
      const renderer = new TemplateRecordSheetRenderer();
      expect(() => renderer.document).toThrow('Template not loaded');
      expect(() => renderer.root).toThrow('Template not loaded');
    });

    it('throws when the template fetch fails', async () => {
      mockFetch.mockResolvedValue({ ok: false, status: 404 });
      const renderer = new TemplateRecordSheetRenderer();
      await expect(
        renderer.loadTemplate('/record-sheets/templates_us/missing.svg'),
      ).rejects.toThrow();
    });

    it.each([
      ['an HTML page', '<!DOCTYPE html><html><body>Not found</body></html>'],
      ['malformed SVG', '<svg xmlns="http://www.w3.org/2000/svg"><text>'],
    ])(
      'does not cache %s served with 200, so Retry refetches',
      async (_label, badBody) => {
        const path = '/record-sheets/templates_us/retry.svg';
        mockTemplateBodies(path, [badBody, TEMPLATE_SVG]);

        await expect(
          new TemplateRecordSheetRenderer().loadTemplate(path),
        ).rejects.toThrow();
        const retry = new TemplateRecordSheetRenderer();
        await retry.loadTemplate(path);
        expect(retry.document.getElementById('type')).not.toBeNull();
        await new TemplateRecordSheetRenderer().loadTemplate(path);

        expect(templateRequests(path)).toBe(2);
      },
    );

    it('evicts a fresh cached body that fails to parse as a template', async () => {
      const path = '/record-sheets/templates_us/preloaded.svg';
      mockTemplateBodies(path, [
        '<html>Preloaded error page</html>',
        TEMPLATE_SVG,
      ]);
      await getMmDataAssetService().loadSVG(path);

      await expect(
        new TemplateRecordSheetRenderer().loadTemplate(path),
      ).rejects.toThrow();
      const retry = new TemplateRecordSheetRenderer();
      await retry.loadTemplate(path);

      expect(retry.root.tagName.toLowerCase()).toBe('svg');
      expect(templateRequests(path)).toBe(2);
    });
  });

  describe('applyBindings', () => {
    it('fits measured overflow to the original field width without stretching short text', async () => {
      mockTemplateResponse(`<svg xmlns="http://www.w3.org/2000/svg">
        <text id="type" style="font-size:7.2px;mml-field-width:70.25">Lorem Ipsum</text>
        <text id="role" style="mml-field-width: 50;">Lorem Ipsum</text>
        <text id="unused" style="mml-field-width:12">Native</text>
        <text id="tonnage" style="mml-field-width:bad"/>
      </svg>`);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');
      renderer.mount();
      const type = renderer.root.querySelector('#type')!;
      for (const el of renderer.root.querySelectorAll('text')) {
        Object.defineProperty(el, 'getComputedTextLength', {
          value: () => (el.textContent?.length ?? 0) * 5,
        });
      }
      renderer.applyBindings({
        type: 'Basilisk ProtoMech (Quad)',
        role: 'Scout',
        tonnage: '7',
      });
      expect(type.getAttribute('textLength')).toBe('70.25');
      expect(type.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
      expect(renderer.root.querySelectorAll('[textLength]')).toHaveLength(1);
      renderer.applyBindings({ type: 'Centaur' });
      expect(type.hasAttribute('textLength')).toBe(false);
      expect(type.hasAttribute('lengthAdjust')).toBe(false);
      renderer.unmount();
    });

    it('injects text by element ID', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      renderer.applyBindings({ type: 'Manticore', tonnage: '50', bv: '1247' });

      expect(renderer.document.getElementById('type')?.textContent).toBe(
        'Manticore',
      );
      expect(renderer.document.getElementById('tonnage')?.textContent).toBe(
        '50',
      );
      expect(renderer.document.getElementById('bv')?.textContent).toBe('1247');
    });

    it('leaves elements absent from the binding map unchanged', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      renderer.applyBindings({ type: 'OnlyType' });

      expect(renderer.document.getElementById('tonnage')?.textContent).toBe('');
    });

    it('silently skips bindings for IDs not present in the template', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      expect(() =>
        renderer.applyBindings({ nonExistentId: 'value' }),
      ).not.toThrow();
    });
  });

  describe('off-screen mount lifecycle', () => {
    it('attaches the SVG to the document on mount and detaches on unmount', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      expect(renderer.isMounted).toBe(false);

      renderer.mount();
      expect(renderer.isMounted).toBe(true);
      // The SVG root is attached to a node inside the live document.
      expect(document.body.contains(renderer.root)).toBe(true);

      renderer.unmount();
      expect(renderer.isMounted).toBe(false);
      expect(document.body.contains(renderer.root)).toBe(false);
    });

    it('mount is idempotent', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      renderer.mount();
      renderer.mount();
      expect(renderer.isMounted).toBe(true);
      // Exactly one off-screen container exists.
      expect(document.body.children.length).toBe(1);
    });

    it('getSVGString unmounts the off-screen container as a side effect', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      renderer.mount();
      const svg = renderer.getSVGString();

      expect(svg).toContain('<svg');
      expect(renderer.isMounted).toBe(false);
      expect(document.body.children.length).toBe(0);
    });
  });

  describe('awaitFontsReady', () => {
    it('resolves without throwing (font-readiness gate)', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');
      await expect(renderer.awaitFontsReady()).resolves.toBeUndefined();
    });
  });

  describe('applyPips', () => {
    it('invokes the applicator for resolvable pip groups', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      const seen: string[] = [];
      const fills: PipFill[] = [{ groupId: 'armorPipsFR', count: 10 }];
      renderer.applyPips(fills, (_doc, group, fill) => {
        seen.push(`${group.getAttribute('id')}:${fill.count}`);
      });

      expect(seen).toEqual(['armorPipsFR:10']);
    });

    it('falls back to the <id>grouped element when the primary is absent', async () => {
      mockTemplateResponse(
        '<svg xmlns="http://www.w3.org/2000/svg"><g id="armorPipsLSgrouped"/></svg>',
      );
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      const seen: (string | null)[] = [];
      renderer.applyPips(
        [{ groupId: 'armorPipsLS', count: 9 }],
        (_doc, group) => {
          seen.push(group.getAttribute('id'));
        },
      );

      expect(seen).toEqual(['armorPipsLSgrouped']);
    });

    it('skips fills with a zero or negative count', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      const applicator = jest.fn();
      renderer.applyPips(
        [
          { groupId: 'armorPipsFR', count: 0 },
          { groupId: 'armorPipsFR', count: -3 },
        ],
        applicator,
      );

      expect(applicator).not.toHaveBeenCalled();
    });

    it('does not invoke the applicator for an unresolvable group ID', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      const applicator = jest.fn();
      renderer.applyPips(
        [{ groupId: 'armorPipsNONEXISTENT', count: 5 }],
        applicator,
      );

      expect(applicator).not.toHaveBeenCalled();
    });
  });

  describe('getSVGString', () => {
    it('serializes the (mutated) template document', async () => {
      mockTemplateResponse(TEMPLATE_SVG);
      const renderer = new TemplateRecordSheetRenderer();
      await renderer.loadTemplate('/x.svg');

      renderer.applyBindings({ type: 'Serialized' });
      const svg = renderer.getSVGString();

      expect(svg).toContain('<svg');
      expect(svg).toContain('Serialized');
    });

    it('throws when no template is loaded', () => {
      const renderer = new TemplateRecordSheetRenderer();
      expect(() => renderer.getSVGString()).toThrow('Template not loaded');
    });
  });
});
