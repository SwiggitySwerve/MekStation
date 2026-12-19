/** Titans lane: original art directions for 95 to 200 ton bipeds.
 * Presentation data only; left and right are the figure's own sides.
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 */
import { model } from '../recipe';

// One line for the main parts, then one per accent.
// oxfmt-ignore
export const titans = [
  // Hunched keel prow, left-arm cannon and a right-torso missile block.
  model('albatross-alb-3u', 'stride', 'keel', 'visor', ['barrel', 'gauntlet'], ['tube', 'rack'], 'hump', 'brow',
    ['top', 'weapon', [6, 1, 1], [5, 6, 3]],
    ['chest', 'armor', [0, 1, -2], [6, 3, 6], { pitch: -15 }]),
  model('amarok-unknown', 'braced', 'slab', 'turret', ['stub', 'stub'], ['drum', 'tower'], 'spine', 'tusks',
    ['chest', 'eye', [0, 1, 0], [4, 2, 4]],
    ['right', 'weapon', [0, 3, 1], [3, 8, 3]]),
  // Annihilator: barrel chest, two heavy cannon arms and two shoulder cannons;
  // slow and planted with a jutting beak and low chin guard.
  model('annihilator-anh-1x', 'pillar', 'barrel', 'beak', ['twin', 'twin'], ['tube', 'tube'], 'vent', 'chin',
    ['chest', 'weapon', [5, 2, 1], [3, 5, 3], undefined, 'pair'],
    ['crown', 'weapon', [0, 2, 0], [2, 3, 2]],
    ['hips', 'armor', [0, 2, -2], [10, 3, 4], { pitch: 10 }]),
  model('archangel-c-ang-o-invictus', 'stride', 'shield', 'mask', ['hand', 'barrel'], ['guard', 'guard'], 'wings', 'crest',
    ['crown', 'weapon', [0, 3, 1], [2, 6, 2]],
    ['back', 'glint', [0, -1, 3], [12, 2, 3], { pitch: -20 }]),
  // Atlas: blocky trunk, skull-like mask with a heavy brow, missile rack on the
  // left shoulder and a big right-chest cannon mouth.
  model('atlas-as7-d', 'pillar', 'block', 'mask', ['hand', 'hand'], ['rack', 'pad'], 'hump', 'brow',
    ['chest', 'weapon', [6, 2, -2], [4, 4, 4]],
    ['crown', 'helmet', [0, 0, 1], [6, 4, 2]],
    ['chest', 'trim', [0, 1, -4], [8, 2, 2]]),
  // Atlas II keeps the skull but swaps the cannon to the right arm and the
  // missiles to the right shoulder.
  model('atlas-ii-as7-d-h', 'pillar', 'block', 'mask', ['hand', 'barrel'], ['pad', 'rack'], 'hump', 'brow',
    ['chest', 'weapon', [-6, 1, -1], [4, 3, 3]],
    ['crown', 'helmet', [0, 0, 1], [6, 4, 2]],
    ['top', 'armor', [-6, 0, 1], [4, 5, 2], { roll: -10 }]),
  // Atlas III: heavier gauntlet, long rifle arm and twin launcher shoulders.
  model('atlas-iii-as7-d2', 'pillar', 'block', 'mask', ['gauntlet', 'barrel'], ['tube', 'rack'], 'vent', 'brow',
    ['crown', 'helmet', [0, -1, 1], [7, 5, 3]],
    ['back', 'armor', [0, -1, 2], [10, 3, 5]],
    ['chest', 'glint', [0, 1, -3], [10, 2, 1]]),
  // Banshee: tall and narrow-waisted with a hooded head, a long right-torso
  // projector barrel and a stubby left-chest cannon.
  model('banshee-bnc-3e', 'stride', 'taper', 'hood', ['hand', 'hand'], ['drum', 'tube'], 'none', 'crest',
    ['right', 'weapon', [0, 4, 1], [3, 9, 3]],
    ['chest', 'weapon', [-5, 2, 0], [3, 4, 3]],
    ['crown', 'weapon', [0, 2, 0], [2, 3, 2]]),
  // Rhino-like: flat slab body, horned brow and a nose horn.
  model('behemoth-4', 'stout', 'slab', 'recess', ['twin', 'twin'], ['rack', 'rack'], 'hump', 'horns',
    ['chest', 'weapon', [7, 2, 1], [4, 5, 4], undefined, 'pair'],
    ['crown', 'armor', [0, 3, 0], [2, 3, 4], { pitch: -20 }]),
  model('berserker-brz-a3', 'stride', 'taper', 'visor', ['barrel', 'blade'], ['pad', 'pad'], 'jets', 'brow',
    ['chest', 'glint', [0, 1, 2], [3, 2, 2]],
    ['crown', 'weapon', [0, 2, 0], [2, 3, 2]]),
  // Shark nose, dorsal fin and an artillery tube rising on the right.
  model('bull-shark-bsk-maz', 'braced', 'keel', 'beak', ['twin', 'twin'], ['pad', 'tower'], 'fin', 'chin',
    ['top', 'weapon', [6, 2, 3], [3, 12, 3], { pitch: 25 }],
    ['back', 'armor', [0, -2, 4], [2, 6, 5], { pitch: -25 }]),
  // Two sensor "heads" flank the hood.
  model('cerberus-mr-v2', 'stride', 'castle', 'hood', ['barrel', 'barrel'], ['guard', 'guard'], 'tank', 'ears',
    ['top', 'helmet', [6, 3, 1], [3, 4, 3], undefined, 'pair'],
    ['crown', 'eye', [0, 2, 0], [3, 2, 1]]),
  model('colossus-cl-p3', 'pillar', 'shield', 'bridge', ['twin', 'twin'], ['slope', 'slope'], 'vent', 'cowl',
    ['chest', 'weapon', [0, 2, -2], [5, 5, 5]]),
  model('corsair-cor-5r', 'braced', 'arch', 'offset', ['box', 'hand'], ['pad', 'rack'], 'none', 'cheeks',
    ['chest', 'weapon', [6, 2, -1], [3, 4, 3]],
    ['top', 'trim', [0, -2, 1], [8, 3, 2]]),
  model('crucible-2', 'pillar', 'castle', 'turret', ['pod', 'pod'], ['tube', 'tube'], 'mast', 'sensor',
    ['chest', 'weapon', [6, 2, 0], [3, 6, 3], undefined, 'pair']),
  // Swan-like: slim crown neck and swept back fins.
  model('cygnus-2', 'stride', 'barrel', 'bubble', ['barrel', 'barrel'], ['none', 'none'], 'fin', 'crest',
    ['crown', 'helmet', [0, 2, 1], [2, 4, 5], { pitch: 20 }],
    ['back', 'armor', [5, -2, 3], [2, 6, 4], { yaw: 20, pitch: -30 }, 'pair']),
  // Daishi: hunched, very broad slab with the head sunk into the chest, two
  // massive triple-weapon arms, flared shoulder plates and a small left launcher.
  model('daishi-prime', 'braced', 'slab', 'recess', ['twin', 'twin'], ['slope', 'slope'], 'hump', 'cowl',
    ['top', 'armor', [8, 0, 2], [4, 6, 2], { roll: -20 }, 'pair'],
    ['top', 'weapon', [-5, 1, 2], [4, 4, 2]],
    ['chest', 'eye', [0, 2, 1], [6, 1, 1]]),
  model('devastator-dvs-2-ec', 'pillar', 'block', 'visor', ['barrel', 'barrel'], ['guard', 'guard'], 'hump', 'brow',
    ['chest', 'eye', [5, 1, 1], [3, 2, 3], undefined, 'pair'],
    ['top', 'frame', [0, -2, 1], [10, 3, 2]]),
  // Construction rig: crane claw, warning beacon and a hazard band.
  model('diomede-d-m3d-3-constructionmech', 'stout', 'block', 'bridge', ['claw', 'hand'], ['rack', 'rack'], 'tank', 'beacon',
    ['crown', 'glint', [0, 0, 1], [3, 3, 2]],
    ['chest', 'trim', [0, 1, -3], [14, 2, 2]]),
  // Two enormous chest barrels dominate the outline.
  model('fafnir-fnr-5', 'braced', 'slab', 'recess', ['gauntlet', 'gauntlet'], ['drum', 'drum'], 'none', 'chin',
    ['chest', 'weapon', [6, 3, 0], [4, 8, 4], undefined, 'pair'],
    ['crown', 'weapon', [0, 2, 0], [2, 3, 2]]),
  model('gladiator-prime', 'stride', 'taper', 'mask', ['barrel', 'gauntlet'], ['pad', 'spike'], 'jets', 'horns',
    ['chest', 'weapon', [5, 2, 2], [2, 3, 2]],
    ['back', 'frame', [0, -1, 2], [8, 2, 6]]),
  model('gladiator-b-prime', 'stride', 'taper', 'mask', ['box', 'gauntlet'], ['tube', 'spike'], 'jets', 'cowl',
    ['top', 'weapon', [-6, 3, 1], [3, 8, 3]],
    ['chest', 'weapon', [5, 2, 1], [2, 4, 2]]),
  model('grand-titan-t-it-n10m', 'pillar', 'arch', 'visor', ['box', 'twin'], ['rack', 'rack'], 'hump', 'crest',
    ['crown', 'frame', [0, -1, 1], [3, 3, 3]],
    ['chest', 'armor', [0, 1, -2], [10, 2, 5], { pitch: -10 }]),
  model('hauptmann-ha1-o', 'stride', 'shield', 'turret', ['twin', 'twin'], ['drum', 'pad'], 'none', 'brow',
    ['chest', 'weapon', [-6, 2, -1], [5, 5, 5]],
    ['top', 'weapon', [5, 1, 1], [2, 3, 2], undefined, 'pair']),
  model('hellstar-2', 'braced', 'castle', 'visor', ['barrel', 'barrel'], ['vent', 'vent'], 'vent', 'horns',
    ['chest', 'glint', [5, 2, 0], [3, 2, 3], undefined, 'pair'],
    ['top', 'frame', [0, -3, 1], [12, 2, 2]]),
  model('imp-imp-1a', 'stout', 'barrel', 'beak', ['gauntlet', 'box'], ['tube', 'tube'], 'jets', 'ears',
    ['chest', 'glint', [0, 2, 0], [3, 2, 3]],
    ['top', 'weapon', [5, 2, 1], [3, 7, 3], undefined, 'pair']),
  // Low-slung stealth wedge with a dish on the left shoulder.
  model('iron-cheetah-prime', 'runner', 'wedge', 'visor', ['pod', 'barrel'], ['dish', 'none'], 'none', 'ears',
    ['back', 'armor', [0, -1, 2], [12, 4, 3], { pitch: -35 }]),
  model('jupiter-unknown', 'pillar', 'slab', 'bubble', ['barrel', 'barrel'], ['rack', 'rack'], 'mast', 'sensor',
    ['top', 'weapon', [6, 3, 2], [3, 8, 3], undefined, 'pair'],
    ['crown', 'eye', [0, 2, 0], [4, 2, 1]]),
  // King Crab: low, wide saucer shell, glass strip cockpit, pincer arms, and
  // two huge cannon mouths low on the chest.
  model('king-crab-kgc-0000', 'braced', 'saucer', 'bridge', ['claw', 'claw'], ['rack', 'tube'], 'none', 'cheeks',
    ['chest', 'weapon', [7, 2, -1], [4, 5, 4], undefined, 'pair'],
    ['crown', 'eye', [2, 1, 0], [2, 2, 3], { pitch: 15 }, 'pair'],
    ['back', 'armor', [0, -1, 1], [16, 3, 3], { pitch: -10 }]),
  // Bear: claws, round barrel chest, ears and a right-chest cannon.
  model('kodiak-unknown', 'braced', 'barrel', 'mask', ['claw', 'claw'], ['pad', 'tower'], 'hump', 'ears',
    ['chest', 'weapon', [6, 2, 0], [4, 5, 4]],
    ['chest', 'eye', [0, 1, 2], [3, 2, 2]]),
  model('kodiak-ii-unknown', 'braced', 'barrel', 'mask', ['box', 'box'], ['rack', 'tube'], 'hump', 'ears',
    ['top', 'weapon', [-6, 1, 1], [4, 5, 3]],
    ['back', 'armor', [0, -1, 2], [10, 3, 4]]),
  model('kraken-unknown', 'pillar', 'castle', 'bridge', ['box', 'box'], ['guard', 'guard'], 'tank', 'cowl',
    ['chest', 'weapon', [6, 2, 2], [2, 3, 2]],
    ['back', 'trim', [5, -1, 0], [3, 3, 6], undefined, 'pair']),
  model('kraken-xr-unknown', 'pillar', 'castle', 'bridge', ['twin', 'twin'], ['rack', 'rack'], 'tank', 'cowl',
    ['top', 'weapon', [-6, 3, 1], [3, 7, 3]],
    ['back', 'trim', [5, -1, 0], [3, 3, 6], undefined, 'pair']),
  // First-generation look: riveted band, searchlight, plain round hull.
  model('mackie-msk-5s', 'stout', 'barrel', 'bubble', ['gauntlet', 'barrel'], ['none', 'none'], 'none', 'plain',
    ['chest', 'trim', [0, 1, 0], [16, 2, 2]],
    ['crown', 'glint', [0, 2, 0], [2, 2, 2]],
    ['chest', 'eye', [0, 2, -3], [3, 2, 3]]),
  model('malice-mal-xt', 'stride', 'wedge', 'mantis', ['twin', 'twin'], ['tube', 'tube'], 'spine', 'whip',
    ['top', 'frame', [6, 0, 2], [2, 5, 4], { roll: 20 }, 'pair']),
  // Marauder II: reverse-knee stance, wide glass canopy, forearm gun boxes,
  // jump packs and a long dorsal barrel over the right shoulder.
  model('marauder-ii-mad-4a', 'reverse', 'keel', 'bridge', ['box', 'box'], ['slope', 'slope'], 'jets', 'brow',
    ['top', 'weapon', [4, 2, 2], [3, 14, 3]],
    ['top', 'frame', [4, -2, 1], [4, 4, 2]],
    ['hips', 'armor', [0, 2, -1], [8, 2, 3], { pitch: 15 }]),
  model('mastodon-prime', 'pillar', 'slab', 'hood', ['barrel', 'barrel'], ['rack', 'rack'], 'hump', 'tusks',
    ['crown', 'helmet', [0, 2, 0], [3, 4, 3], { pitch: -25 }]),
  // Polearm-straight command mast.
  model('naginata-ng-c3a', 'stride', 'taper', 'visor', ['barrel', 'box'], ['rack', 'rack'], 'mast', 'sensor',
    ['top', 'frame', [-5, -2, 2], [2, 2, 6]]),
  model('nightstar-nsr-9j', 'runner', 'shield', 'hood', ['barrel', 'barrel'], ['pad', 'tube'], 'none', 'crest',
    ['crown', 'eye', [0, 2, 0], [2, 2, 1]],
    ['chest', 'armor', [0, 1, -1], [6, 2, 6], { pitch: -10 }]),
  // Superheavy: three chest muzzles, triple-wide shoulders.
  model('omega-shp-4x', 'pillar', 'slab', 'recess', ['barrel', 'barrel'], ['drum', 'drum'], 'tank', 'chin',
    ['chest', 'weapon', [7, 2, 0], [3, 6, 3], undefined, 'pair'],
    ['chest', 'weapon', [0, 2, -2], [3, 6, 3]]),
  // Killer-whale dorsal fin on a 200-ton castle.
  model('orca-oc-1x', 'pillar', 'castle', 'bridge', ['twin', 'barrel'], ['rack', 'tube'], 'fin', 'brow',
    ['top', 'armor', [0, -2, 3], [2, 6, 6], { pitch: -30 }],
    ['chest', 'eye', [0, 2, -2], [4, 2, 3]]),
  model('pendragon-pdg-1x-muse-red', 'stride', 'shield', 'mask', ['box', 'box'], ['tube', 'pad'], 'split', 'crest',
    ['back', 'armor', [5, -2, 3], [2, 4, 5], { roll: 25 }, 'pair']),
  model('pillager-plg-1n', 'stout', 'block', 'beak', ['hand', 'hand'], ['drum', 'drum'], 'none', 'chin',
    ['chest', 'weapon', [6, 2, 0], [4, 5, 4], undefined, 'pair'],
    ['chest', 'trim', [0, 1, -4], [4, 2, 2]]),
  model('sagittaire-sgt-8r', 'stride', 'arch', 'mask', ['twin', 'pod'], ['tube', 'pad'], 'vent', 'brow',
    ['crown', 'eye', [0, 2, 0], [3, 2, 1]],
    ['chest', 'glint', [0, 2, 0], [2, 2, 2]]),
  // Artillery tube on the left shoulder, cockpit offset to the left.
  model('schwerer-gustav-unknown', 'braced', 'block', 'offset', ['barrel', 'twin'], ['tower', 'none'], 'tank', 'beacon',
    ['top', 'weapon', [-6, 3, 3], [3, 14, 3], { pitch: 20 }]),
  model('scylla-unknown', 'stride', 'barrel', 'turret', ['box', 'box'], ['pad', 'tube'], 'spine', 'whip',
    ['crown', 'weapon', [0, 3, 0], [2, 5, 2]]),
  // Bird hocks and a crested beak.
  model('shrike-unknown', 'reverse', 'taper', 'beak', ['barrel', 'none'], ['tube', 'tube'], 'fin', 'crest',
    ['chest', 'weapon', [0, 2, 1], [4, 3, 3]],
    ['hips', 'armor', [0, -3, 0], [4, 5, 2], { pitch: -20 }]),
  model('storm-giant-2', 'pillar', 'castle', 'hood', ['box', 'box'], ['pad', 'drum'], 'mast', 'brow',
    ['crown', 'weapon', [0, 3, 0], [2, 4, 2]],
    ['chest', 'weapon', [6, 2, 1], [4, 5, 4]]),
  // Angel: halo beacon, wings, and rocket pods at the hips.
  model('tenshi-tn-10-o', 'runner', 'taper', 'visor', ['barrel', 'gauntlet'], ['fin', 'fin'], 'wings', 'beacon',
    ['hips', 'weapon', [5, 1, -3], [2, 3, 4], undefined, 'pair'],
    ['crown', 'glint', [0, -1, 2], [5, 2, 1]]),
  model('thunder-hawk-tdk-7x', 'stout', 'shield', 'hood', ['hand', 'barrel'], ['tube', 'tube'], 'none', 'brow',
    ['top', 'weapon', [5, 2, 1], [3, 8, 3], undefined, 'pair']),
  model('titan-ti-1a', 'pillar', 'arch', 'visor', ['hand', 'hand'], ['tube', 'tube'], 'none', 'crest',
    ['chest', 'weapon', [0, 1, -2], [5, 3, 4]]),
  model('titan-ii-ti-2p', 'pillar', 'arch', 'hood', ['pod', 'barrel'], ['drum', 'drum'], 'vent', 'crest',
    ['chest', 'glint', [0, 2, -1], [2, 2, 2]],
    ['crown', 'eye', [0, 2, 0], [2, 2, 1]]),
  model('tomahawk-prime', 'stride', 'block', 'visor', ['twin', 'twin'], ['rack', 'rack'], 'none', 'chin',
    ['crown', 'helmet', [0, 0, 1], [2, 5, 4]],
    ['chest', 'glint', [0, 1, 2], [2, 2, 2]]),
  model('tomahawk-ii-prime', 'stride', 'block', 'visor', ['twin', 'twin'], ['pad', 'pad'], 'vent', 'crest',
    ['crown', 'weapon', [0, 3, 0], [2, 4, 2]],
    ['top', 'armor', [6, 0, 1], [3, 5, 2], { roll: 15 }, 'pair']),
  // Hunched bird: two towering missile shoulders, beaked head.
  model('turkina-prime', 'stride', 'arch', 'beak', ['barrel', 'barrel'], ['tower', 'tower'], 'none', 'crest',
    ['chest', 'armor', [0, 2, -2], [6, 3, 6], { pitch: -20 }]),
  model('vanquisher-vqr-2a', 'pillar', 'castle', 'turret', ['barrel', 'barrel'], ['slope', 'slope'], 'none', 'cowl',
    ['crown', 'weapon', [0, 3, 0], [2, 4, 2]],
    ['back', 'armor', [0, -1, 2], [12, 3, 4], { pitch: -15 }]),
] as const;
