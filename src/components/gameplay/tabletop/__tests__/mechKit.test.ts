/**
 * Tabletop mech kit: every silhouette family builds a distinct original
 * model, and sibling light scouts differ by kit even at the same weight.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import {
  MiniatureKit,
  MiniatureProfile,
  resolveMiniatureKit,
  resolveMiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import {
  buildMechModel,
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../mechKit';

function signature(parts: readonly IMechPart[]): string {
  return parts
    .map((p) => `${p.id}:${p.size.map((n) => n.toFixed(1)).join('x')}`)
    .sort()
    .join('|');
}

function topZ(parts: readonly IMechPart[]): number {
  return Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2));
}

describe('resolveMiniatureKit', () => {
  it('gives the two light scout families different kits', () => {
    const wasp = resolveMiniatureKit({ name: 'Wasp WSP-1A' });
    const stinger = resolveMiniatureKit({ name: 'Stinger STG-3R' });
    expect(wasp).toBe(MiniatureKit.Fins);
    expect(stinger).toBe(MiniatureKit.Pods);
    expect(
      resolveMiniatureProfile({
        name: 'Wasp WSP-1A',
        weight: 'light',
        archetype: 'humanoid',
      }),
    ).toBe(
      resolveMiniatureProfile({
        name: 'Stinger STG-3R',
        weight: 'light',
        archetype: 'humanoid',
      }),
    );
  });

  it('falls back to the standard kit for unknown or redacted names', () => {
    expect(resolveMiniatureKit({ name: 'Hidden contact' })).toBe(
      MiniatureKit.Standard,
    );
    expect(resolveMiniatureKit({})).toBe(MiniatureKit.Standard);
  });
});

describe('buildMechModel', () => {
  const families = Object.values(MiniatureProfile);

  it('builds a distinct model for every family', () => {
    const sigs = families.map((profile) =>
      signature(
        buildMechModel({
          profile,
          kit: MiniatureKit.Standard,
          archetype: 'humanoid',
          scale: 1,
        }),
      ),
    );
    expect(new Set(sigs).size).toBe(families.length);
  });

  it('separates fin and pod scouts by their kit parts', () => {
    const base = {
      profile: MiniatureProfile.Scout,
      archetype: 'humanoid' as const,
      scale: 1,
    };
    const fins = buildMechModel({ ...base, kit: MiniatureKit.Fins });
    const pods = buildMechModel({ ...base, kit: MiniatureKit.Pods });
    const ids = (parts: readonly IMechPart[]): string[] =>
      parts.map((p) => p.id);
    expect(ids(fins).some((id) => id.startsWith('fin'))).toBe(true);
    expect(ids(fins).some((id) => id.startsWith('pod'))).toBe(false);
    expect(ids(pods).some((id) => id.startsWith('pod'))).toBe(true);
    expect(ids(pods).some((id) => id.startsWith('fin'))).toBe(false);
  });

  it('gives every humanoid a bright eye, light helmet and dark limb frame', () => {
    for (const profile of families) {
      const parts = buildMechModel({
        profile,
        kit: MiniatureKit.Standard,
        archetype: 'humanoid',
        scale: 1,
      });
      const materials = new Set(parts.map((p) => p.material));
      expect(materials.has(MechPartMaterial.Eye)).toBe(true);
      expect(materials.has(MechPartMaterial.Helmet)).toBe(true);
      expect(materials.has(MechPartMaterial.Frame)).toBe(true);
      expect(
        parts.some(
          (p) =>
            p.group === MechPartGroup.Lower &&
            p.material === MechPartMaterial.Frame,
        ),
      ).toBe(true);
    }
  });

  it('stands on the ground and scales with weight', () => {
    const input = {
      profile: MiniatureProfile.Trooper,
      kit: MiniatureKit.Standard,
      archetype: 'humanoid' as const,
    };
    const small = buildMechModel({ ...input, scale: 1 });
    const big = buildMechModel({ ...input, scale: 1.25 });
    const minZ = Math.min(...small.map((p) => p.center[2] - p.size[2] / 2));
    expect(minZ).toBeCloseTo(0, 5);
    expect(topZ(big)).toBeCloseTo(topZ(small) * 1.25, 5);
    expect(topZ(small)).toBeGreaterThan(36);
    expect(topZ(small)).toBeLessThan(52);
  });

  it('builds a four-legged body for quads and wings for LAMs', () => {
    const quad = buildMechModel({
      profile: MiniatureProfile.Brawler,
      kit: MiniatureKit.Standard,
      archetype: 'quad',
      scale: 1,
    });
    expect(quad.filter((p) => p.id.startsWith('foot')).length).toBe(4);
    const lam = buildMechModel({
      profile: MiniatureProfile.Trooper,
      kit: MiniatureKit.Standard,
      archetype: 'lam',
      scale: 1,
    });
    expect(lam.some((p) => p.id.startsWith('wing'))).toBe(true);
  });
});

describe('miniature character', () => {
  const humanoids = Object.values(MiniatureProfile).filter(
    (p) => p !== MiniatureProfile.Strider,
  );
  const build = (profile: MiniatureProfile, kit = MiniatureKit.Standard) =>
    buildMechModel({ profile, kit, archetype: 'humanoid', scale: 1 });
  const part = (parts: readonly IMechPart[], id: string): IMechPart => {
    const found = parts.find((p) => p.id === id);
    if (!found) throw new Error(`missing ${id}`);
    return found;
  };
  const front = (p: IMechPart): number => p.center[1] + p.size[1] / 2;

  it('gives every humanoid a chunky face: brow, jaw, wide visor and a glint', () => {
    for (const profile of humanoids) {
      const parts = build(profile);
      const head = part(parts, 'head');
      const visor = part(parts, 'visor');
      const eye = part(parts, 'eye');
      const glint = part(parts, 'glint');
      expect(part(parts, 'brow').material).toBe(MechPartMaterial.Armor);
      expect(part(parts, 'jaw').material).toBe(MechPartMaterial.Helmet);
      expect(front(part(parts, 'jaw'))).toBeGreaterThan(front(head));
      expect(visor.size[0]).toBeGreaterThanOrEqual(head.size[0] * 0.85);
      expect(eye.size[2]).toBeGreaterThanOrEqual(visor.size[2] * 0.5);
      // The glint sits proud of the lit eye, high and off-centre.
      expect(glint.material).toBe(MechPartMaterial.Glint);
      expect(front(glint)).toBeGreaterThan(front(eye));
      expect(glint.center[2]).toBeGreaterThan(eye.center[2]);
      expect(glint.center[0]).not.toBe(eye.center[0]);
    }
  });

  it('backs a light chest plate with a dark backpack', () => {
    for (const profile of humanoids) {
      const parts = build(profile);
      const torso = part(parts, 'torso');
      const pack = part(parts, 'backpack');
      const chest = part(parts, 'chest');
      expect(pack.material).toBe(MechPartMaterial.Frame);
      expect(pack.center[1]).toBeLessThan(torso.center[1] - torso.size[1] / 2);
      expect(chest.material).toBe(MechPartMaterial.Trim);
      expect(front(chest)).toBeGreaterThan(front(torso));
    }
  });

  it('strides forward, leaning in, with the arms swinging against the legs', () => {
    for (const profile of humanoids) {
      const parts = build(profile);
      const stride =
        part(parts, 'foot-l').center[1] - part(parts, 'foot-r').center[1];
      expect(stride).toBeGreaterThanOrEqual(6);
      expect(part(parts, 'head').center[1]).toBeGreaterThan(
        part(parts, 'pelvis').center[1] + 1,
      );
      expect(part(parts, 'head').pitch ?? 0).toBeGreaterThan(0);
      // Left leg leads, so the right arm swings forward.
      expect(part(parts, 'forearm-r').center[1]).toBeGreaterThan(
        part(parts, 'forearm-l').center[1] + 2,
      );
    }
  });

  it('sweeps the fin scout wings outward and loads one shoulder of the pod scout', () => {
    const fins = build(MiniatureProfile.Scout, MiniatureKit.Fins);
    const pods = build(MiniatureProfile.Scout, MiniatureKit.Pods);
    const wingL = part(fins, 'fin-back-l');
    const wingR = part(fins, 'fin-back-r');
    expect(wingR.yaw).toBeGreaterThan(10);
    expect(wingL.yaw).toBe(-(wingR.yaw ?? 0));
    expect(wingR.roll).toBeGreaterThan(0);
    expect(wingL.roll).toBe(-(wingR.roll ?? 0));
    const pod = part(pods, 'pod-shoulder');
    const shoulder = part(pods, 'shoulder-r');
    expect(pod.center[0]).toBeGreaterThan(0);
    expect(pod.size[0]).toBeGreaterThanOrEqual(shoulder.size[0] * 1.4);
    expect(
      pods.some(
        (p) => p.id.startsWith('pod') && p.center[0] < -4 && p.center[2] > 26,
      ),
    ).toBe(false);
  });
});
