/** Scout-lane art directions for the miniature workshop gallery: original,
 * hand-directed silhouettes keyed to exact stock IDs. Rows read
 * id, stance, hull, cockpit, [left, right] arms, [left, right] shoulders,
 * pack, detail, then accents, all from the figure's own view.
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 */
import { model } from '../recipe';

// One row per model reads better than the formatter's 12-line expansion.
// oxfmt-ignore
export const scouts = [
  // Crossbow yoke: a wide limb bar across the shoulders over twin launchers.
  model('arbalest-unknown', 'stride', 'shield', 'visor', ['barrel', 'barrel'], ['rack', 'rack'], 'none', 'brow',
    ['top', 'trim', [0, 1, 1], [24, 2, 2], { pitch: -8 }],
    ['crown', 'eye', [0, 2, 0], [4, 1, 1]]),
  // Hunched long-armed ape with a lone right launcher and a heavy back.
  model('baboon-unknown', 'stout', 'arch', 'hood', ['hand', 'hand'], ['none', 'rack'], 'none', 'brow',
    ['right', 'weapon', [1, 0, 2], [5, 6, 3], { roll: -10 }],
    ['back', 'armor', [0, -1, 2], [10, 3, 4], { pitch: 20 }]),
  model('bear-cub-unknown', 'stout', 'slab', 'recess', ['gauntlet', 'gauntlet'], ['rack', 'drum'], 'none', 'ears',
    ['chest', 'weapon', [0, 1, 1], [2, 2, 2]],
    ['back', 'armor', [0, 0, 0], [14, 3, 8], { pitch: 8 }]),
  // Bandit mask band across the chest under a raked hat brim.
  model('brigand-ldt-1', 'stride', 'wedge', 'mask', ['barrel', 'barrel'], ['tube', 'tube'], 'jets', 'cowl',
    ['chest', 'armor', [0, 0, 2], [14, 2, 3]],
    ['crown', 'trim', [0, -1, 1], [8, 6, 2], { pitch: -15 }]),
  // Shrike: hooked crest and a tail spur over a long right rifle.
  model('butcherbird-prime', 'reverse', 'wedge', 'mantis', ['gauntlet', 'barrel'], ['fin', 'fin'], 'jets', 'crest',
    ['crown', 'armor', [0, -3, 1], [2, 8, 4], { pitch: -30 }],
    ['back', 'trim', [0, -2, 0], [3, 6, 3], { pitch: 30 }]),
  // Herder: left cargo crate, right blade arm with a lamp, playful horns.
  model('cattlemaster-ctl-3r-herder-industrialmech', 'stout', 'block', 'bridge', ['hand', 'blade'], ['none', 'none'], 'none', 'horns',
    ['left', 'frame', [-1, -2, 0], [6, 8, 6]],
    ['right', 'glint', [2, 3, -1], [3, 2, 3]]),
  // Oversized sensor dome head with twin defence dishes.
  model('cephalus-prime', 'runner', 'saucer', 'bubble', ['stub', 'stub'], ['dish', 'dish'], 'mast', 'sensor',
    ['crown', 'eye', [0, 1, 1], [6, 5, 4]]),
  model('chaffee-bt1-servicemech', 'stout', 'barrel', 'bubble', ['claw', 'claw'], ['none', 'none'], 'tank', 'beacon',
    ['chest', 'trim', [0, 1, 2], [5, 1, 1]],
    ['chest', 'trim', [0, 1, 2], [1, 1, 5]]),
  // Classic block brawler: square chest launcher grid, left hand, right box.
  model('commando-com-2d', 'braced', 'block', 'visor', ['hand', 'box'], ['pad', 'none'], 'none', 'chin',
    ['chest', 'weapon', [0, 1, -1], [7, 2, 4]],
    ['crown', 'trim', [0, -1, 0], [2, 5, 2]],
    ['left', 'armor', [-1, 0, 1], [4, 5, 3], { roll: 15 }]),
  // Related Commando with paired torso racks and a deeper chest grid.
  model('commando-iic-unknown', 'braced', 'block', 'mask', ['gauntlet', 'box'], ['rack', 'rack'], 'none', 'chin',
    ['chest', 'weapon', [0, 1, -1], [8, 3, 5]],
    ['crown', 'trim', [0, -1, 0], [2, 6, 2]]),
  model('copper-cpk-19-securitymech', 'stout', 'castle', 'visor', ['twin', 'twin'], ['guard', 'guard'], 'none', 'beacon',
    ['crown', 'glint', [0, 0, 1], [6, 2, 1]]),
  // Tall fur-cap helmet over a slim jumping frame.
  model('cossack-c-sk1', 'stride', 'taper', 'hood', ['gauntlet', 'hand'], ['tube', 'tube'], 'jets', 'plain',
    ['crown', 'armor', [0, 0, 1], [6, 5, 5]],
    ['chest', 'weapon', [0, 1, 1], [3, 2, 2]]),
  model('crimson-hawk-unknown', 'reverse', 'shield', 'visor', ['stub', 'barrel'], ['none', 'tube'], 'jets', 'crest',
    ['back', 'armor', [5, 0, 2], [6, 2, 3], { roll: 25 }, 'pair']),
  // Needle nose with a head gun and a fletching fin.
  model('dart-drt-3s', 'runner', 'wedge', 'visor', ['stub', 'stub'], ['none', 'none'], 'none', 'sensor',
    ['chest', 'weapon', [0, 1, 0], [2, 4, 2]],
    ['crown', 'trim', [0, -2, 1], [1, 5, 2]]),
  model('dasher-prime', 'runner', 'taper', 'mantis', ['barrel', 'box'], ['none', 'drum'], 'vent', 'ears',
    ['back', 'trim', [0, -1, 1], [8, 2, 2], { pitch: -20 }]),
  model('duan-gung-d9-g9', 'stride', 'arch', 'recess', ['barrel', 'barrel'], ['none', 'none'], 'jets', 'brow',
    ['chest', 'weapon', [0, 1, 1], [8, 2, 5]]),
  // Folded wing plates and a hooked beak cockpit.
  model('eagle-egl-1m', 'stride', 'shield', 'beak', ['gauntlet', 'barrel'], ['dish', 'none'], 'jets', 'crest',
    ['back', 'armor', [4, -1, 2], [7, 2, 3], { roll: 20 }, 'pair']),
  // Faceted stealth plates on a lean runner.
  model('ebony-meb-10', 'runner', 'wedge', 'mask', ['stub', 'barrel'], ['none', 'none'], 'none', 'plain',
    ['chest', 'armor', [0, 0, 1], [12, 2, 5], { pitch: 15 }],
    ['top', 'trim', [0, 0, 1], [10, 6, 1]]),
  model('exo-hmx-1-haulermech', 'stout', 'block', 'bubble', ['claw', 'claw'], ['none', 'none'], 'none', 'plain',
    ['back', 'frame', [0, -1, 0], [12, 4, 8]],
    ['top', 'frame', [0, 0, 1], [14, 2, 2]]),
  // Falcon crest and a jutting beak chest over a twin right arm.
  model('fire-falcon-prime', 'reverse', 'taper', 'beak', ['barrel', 'twin'], ['rack', 'none'], 'none', 'crest',
    ['crown', 'trim', [0, -2, 1], [2, 6, 3], { pitch: -25 }],
    ['chest', 'armor', [0, 1, -1], [8, 2, 3], { pitch: -20 }]),
  model('fireball-alm-7d', 'runner', 'barrel', 'bubble', ['stub', 'stub'], ['rack', 'tube'], 'vent', 'plain',
    ['back', 'glint', [0, -1, 0], [6, 2, 4]],
    ['crown', 'trim', [0, -1, 1], [1, 5, 2]]),
  // Round pod body on long legs, oversized right laser, chin nozzle.
  model('flea-fle-4', 'runner', 'barrel', 'bubble', ['stub', 'barrel'], ['none', 'none'], 'none', 'ears',
    ['chest', 'weapon', [0, 1, -3], [3, 3, 2]],
    ['crown', 'eye', [0, 2, 0], [5, 1, 2]],
    ['right', 'weapon', [2, 3, -1], [2, 6, 2]]),
  model('forestrymech-ed-x3', 'stout', 'slab', 'bridge', ['hand', 'blade'], ['none', 'none'], 'tank', 'beacon',
    ['top', 'frame', [0, 0, 2], [16, 8, 2]]),
  // Diamond chest emblem between twin long arms.
  model('gambit-gbt-1g', 'stride', 'taper', 'visor', ['barrel', 'barrel'], ['none', 'rack'], 'none', 'brow',
    ['chest', 'trim', [0, 1, 1], [4, 1, 4], { roll: 45 }]),
  // Mining brute: drill right arm, laser pod left, sprayer tank, lamp.
  model('gulon-gln-1a-miningmech', 'braced', 'slab', 'recess', ['pod', 'hammer'], ['tube', 'none'], 'tank', 'tusks',
    ['crown', 'glint', [0, 1, 1], [3, 2, 2]],
    ['left', 'frame', [-1, 0, 1], [3, 4, 5]]),
  model('ga1n-gn-2o', 'stride', 'shield', 'offset', ['gauntlet', 'barrel'], ['pad', 'guard'], 'none', 'cowl',
    ['right', 'weapon', [1, 0, 1], [3, 6, 3]]),
  model('gunsmith-ch11-ng', 'runner', 'taper', 'mantis', ['gauntlet', 'gauntlet'], ['fin', 'fin'], 'split', 'whip',
    ['chest', 'glint', [0, 1, 1], [8, 1, 2]]),
  // Domed shell hump over clawed arms.
  model('hermit-crab-hmc-13', 'braced', 'saucer', 'recess', ['claw', 'claw'], ['guard', 'guard'], 'hump', 'plain',
    ['back', 'armor', [0, -2, 2], [16, 6, 8], { pitch: -20 }]),
  model('hornet-hnt-151', 'stride', 'wedge', 'visor', ['hand', 'barrel'], ['none', 'rack'], 'jets', 'ears',
    ['back', 'armor', [0, -3, -2], [2, 5, 2], { pitch: 40 }]),
  model('icestorm-unknown', 'runner', 'wedge', 'bubble', ['stub', 'barrel'], ['none', 'none'], 'vent', 'crest',
    ['crown', 'weapon', [0, 0, 1], [3, 3, 2]],
    ['back', 'trim', [4, -1, 2], [2, 4, 5], { roll: 20, pitch: -20 }, 'pair']),
  // Hopping hocks, tall paired ears, tail puff.
  model('jackrabbit-jkr-8t', 'reverse', 'arch', 'hood', ['box', 'barrel'], ['none', 'none'], 'none', 'plain',
    ['crown', 'armor', [2, -1, 2], [1, 2, 5], { roll: 10 }, 'pair'],
    ['back', 'trim', [0, -2, -1], [3, 2, 3]]),
  // Beetle-horn helmet over twin torso racks.
  model('kabuto-kbo-7a', 'stout', 'castle', 'mask', ['hand', 'hand'], ['rack', 'rack'], 'none', 'horns',
    ['crown', 'helmet', [0, 1, 2], [2, 3, 6], { pitch: -20 }],
    ['crown', 'helmet', [0, -1, 0], [10, 6, 2]]),
  // Squat jumper with missile arms; the Standard below keeps the body.
  model('koshi-prime', 'stout', 'barrel', 'visor', ['box', 'pod'], ['none', 'none'], 'jets', 'chin',
    ['top', 'trim', [0, 0, 1], [6, 4, 2]]),
  model('koshi-standard-unknown', 'stout', 'barrel', 'visor', ['box', 'box'], ['none', 'dish'], 'jets', 'chin',
    ['top', 'trim', [0, 0, 1], [6, 4, 2]],
    ['right', 'frame', [1, -1, 2], [2, 2, 3]]),
  model('koto-kt-p2', 'stride', 'shield', 'recess', ['stub', 'stub'], ['pad', 'pad'], 'none', 'chin',
    ['chest', 'weapon', [0, 1, 0], [4, 4, 3]],
    ['crown', 'weapon', [2, 1, 0], [1, 3, 1]]),
  // Classic: armless egg body on bird legs, side gun nubs, chin laser.
  model('locust-lct-1v', 'reverse', 'keel', 'beak', ['stub', 'stub'], ['none', 'none'], 'none', 'chin',
    ['chest', 'weapon', [0, 2, -2], [2, 5, 2]],
    ['back', 'frame', [0, -1, 1], [6, 2, 2]]),
  // Locust kin: real arm barrels, dorsal fin, wider chin block.
  model('locust-iic-unknown', 'reverse', 'keel', 'beak', ['barrel', 'barrel'], ['fin', 'fin'], 'vent', 'sensor',
    ['chest', 'weapon', [0, 2, -2], [4, 4, 3]],
    ['top', 'trim', [0, -2, 1], [1, 6, 3], { pitch: -15 }]),
  // Winged-helmet fins on a lean messenger.
  model('mercury-mcy-99', 'runner', 'wedge', 'hood', ['hand', 'barrel'], ['tube', 'none'], 'none', 'ears',
    ['crown', 'trim', [3, -1, 1], [1, 4, 3], { roll: -30, pitch: -20 }, 'pair']),
  model('mjolnir-mlr-b2', 'stout', 'castle', 'visor', ['hand', 'hammer'], ['pad', 'pad'], 'jets', 'brow',
    ['chest', 'weapon', [0, 1, 0], [3, 2, 2]]),
  model('mongoose-mon-66', 'stride', 'taper', 'visor', ['barrel', 'barrel'], ['slope', 'slope'], 'none', 'sensor',
    ['chest', 'weapon', [0, 1, 0], [2, 3, 2]],
    ['back', 'trim', [0, -2, -1], [3, 6, 2], { pitch: 15 }]),
  model('nexus-nxs1-a', 'stride', 'shield', 'bridge', ['twin', 'twin'], ['dish', 'none'], 'jets', 'sensor',
    ['crown', 'frame', [0, -1, 2], [1, 1, 5]]),
  model('nexus-ii-nxs2-a', 'stride', 'shield', 'bridge', ['twin', 'twin'], ['slope', 'slope'], 'jets', 'sensor',
    ['crown', 'frame', [0, -1, 2], [1, 1, 5]],
    ['top', 'frame', [5, -2, 1], [1, 1, 4], { roll: 15 }, 'pair']),
  // Salvager: grab claw left, welder fork right, prehensile tail.
  model('opossum-opo-2-salvagemech', 'braced', 'arch', 'hood', ['claw', 'fork'], ['none', 'none'], 'hump', 'sensor',
    ['back', 'trim', [0, -3, -2], [2, 6, 2], { pitch: 45 }],
    ['chest', 'glint', [0, 1, 1], [3, 1, 2]]),
  model('pathfinder-pff-2', 'runner', 'wedge', 'visor', ['hand', 'barrel'], ['none', 'none'], 'mast', 'sensor',
    ['crown', 'eye', [0, 2, 0], [4, 1, 2]]),
  // Loader with a right hoist tower and jib.
  model('patron-ptn-1-loadermech', 'stout', 'block', 'bridge', ['claw', 'claw'], ['tube', 'tower'], 'none', 'beacon',
    ['right', 'frame', [1, 1, 4], [2, 6, 2], { pitch: -15 }]),
  model('peacekeeper-pk-6-securitymech', 'braced', 'castle', 'visor', ['gauntlet', 'twin'], ['none', 'rack'], 'none', 'brow',
    ['chest', 'trim', [0, 1, 2], [4, 1, 4]],
    ['crown', 'glint', [0, 0, 1], [4, 2, 1]]),
  // Toothy gun row and a dorsal fin.
  model('piranha-unknown', 'runner', 'keel', 'mask', ['barrel', 'barrel'], ['tube', 'tube'], 'none', 'tusks',
    ['chest', 'weapon', [0, 2, -2], [8, 2, 2]],
    ['top', 'trim', [0, -1, 1], [1, 6, 4], { pitch: -20 }]),
  model('pompier-gm-3a-firemech', 'stout', 'barrel', 'bridge', ['hand', 'claw'], ['none', 'dish'], 'tank', 'beacon',
    ['chest', 'frame', [0, 1, -1], [3, 4, 3], { pitch: -10 }]),
  // Quill spray across the back and roof.
  model('porcupine-prc-1n', 'stride', 'barrel', 'recess', ['barrel', 'barrel'], ['spike', 'spike'], 'spine', 'plain',
    ['back', 'armor', [3, -1, 2], [1, 2, 5], { roll: 20, pitch: -30 }, 'pair'],
    ['top', 'armor', [0, -2, 2], [1, 2, 5], { pitch: -30 }]),
  model('prey-seeker-py-sr10', 'runner', 'taper', 'mantis', ['stub', 'stub'], ['tube', 'tube'], 'none', 'whip',
    ['back', 'trim', [0, -2, 1], [2, 6, 2], { pitch: -30 }]),
  // Raptor: twin-gun arms, chest launcher, counterweight tail.
  model('raptor-rtx1-o', 'reverse', 'keel', 'hood', ['twin', 'twin'], ['rack', 'rack'], 'none', 'crest',
    ['chest', 'weapon', [0, 1, 0], [5, 2, 3]],
    ['back', 'armor', [0, -3, 0], [3, 6, 2], { pitch: 20 }]),
  model('red-shift-rds-2a', 'runner', 'wedge', 'visor', ['barrel', 'barrel'], ['fin', 'fin'], 'vent', 'beacon',
    ['crown', 'glint', [0, 1, 1], [3, 2, 1]],
    ['top', 'trim', [0, 0, 1], [2, 12, 1]]),
  model('roadrunner-rd-1r', 'reverse', 'wedge', 'bubble', ['barrel', 'barrel'], ['none', 'none'], 'none', 'crest',
    ['crown', 'trim', [0, -2, 2], [1, 5, 4], { pitch: -35 }],
    ['back', 'trim', [0, -4, 1], [2, 6, 1], { pitch: -15 }]),
  // Patrol loader sibling: taller, twin hoist towers, light bar.
  model('shugosha-ptn-law-loadermech', 'pillar', 'castle', 'bridge', ['hand', 'hand'], ['tower', 'tower'], 'none', 'beacon',
    ['crown', 'glint', [0, 0, 1], [5, 2, 1]]),
  model('sling-sl-1g', 'stride', 'arch', 'hood', ['pod', 'pod'], ['none', 'none'], 'jets', 'sensor',
    ['chest', 'weapon', [0, 1, 0], [5, 2, 3]],
    ['top', 'frame', [0, -1, 2], [16, 2, 2]]),
  model('sokuryou-sku-181-surveymech', 'stout', 'block', 'bubble', ['hand', 'gauntlet'], ['drum', 'dish'], 'mast', 'sensor',
    ['crown', 'glint', [0, 1, 1], [3, 2, 2]]),
  // Armless; one long right-torso laser dominates the outline.
  model('solitaire-unknown', 'runner', 'taper', 'offset', ['stub', 'stub'], ['tube', 'tower'], 'vent', 'plain',
    ['right', 'weapon', [1, 2, 1], [3, 8, 3]],
    ['chest', 'weapon', [0, 1, 0], [2, 3, 2]]),
  model('star-python-unknown', 'stride', 'wedge', 'mask', ['twin', 'twin'], ['dish', 'none'], 'jets', 'cowl',
    ['crown', 'armor', [0, -2, 1], [6, 7, 2], { pitch: -10 }]),
  // Classic slim jumper: left hand, right gun gauntlet, twin back nozzles.
  model('stinger-stg-3r', 'stride', 'taper', 'visor', ['hand', 'gauntlet'], ['none', 'none'], 'jets', 'brow',
    ['back', 'frame', [3, -1, -1], [2, 3, 4], {}, 'pair'],
    ['crown', 'trim', [0, 1, 1], [2, 4, 1]]),
  // Stinger kin: heavier right twin arm and a chest plate.
  model('stinger-iic-unknown', 'stride', 'taper', 'mask', ['gauntlet', 'twin'], ['none', 'none'], 'jets', 'brow',
    ['back', 'frame', [3, -1, -1], [2, 3, 4], {}, 'pair'],
    ['chest', 'armor', [0, 1, 1], [10, 2, 4], { pitch: 10 }]),
  // Wasp kin: shoulder pads and a deeper chest over the leg launcher.
  model('super-wasp-wsp-2a-x', 'runner', 'wedge', 'hood', ['hand', 'gauntlet'], ['pad', 'pad'], 'jets', 'ears',
    ['hips', 'weapon', [-5, 1, -4], [3, 4, 4]],
    ['chest', 'armor', [0, 1, 0], [12, 2, 4]]),
  model('thorn-the-f', 'stride', 'arch', 'recess', ['barrel', 'pod'], ['spike', 'none'], 'none', 'horns',
    ['crown', 'weapon', [0, 2, 0], [2, 3, 2]]),
  model('trooper-tp-1r', 'stout', 'block', 'visor', ['gauntlet', 'stub'], ['pad', 'pad'], 'none', 'brow',
    ['chest', 'weapon', [0, 1, -2], [3, 3, 2]],
    ['crown', 'helmet', [0, 0, 1], [3, 6, 2]]),
  // Classic: light runner, right gun arm, launcher on the left leg.
  model('wasp-wsp-1a', 'runner', 'wedge', 'hood', ['hand', 'barrel'], ['none', 'none'], 'jets', 'ears',
    ['hips', 'weapon', [-5, 1, -4], [3, 4, 4]]),
] as const;
