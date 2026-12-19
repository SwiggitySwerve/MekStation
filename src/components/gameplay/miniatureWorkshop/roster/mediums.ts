/** Medium-lane miniature art directions (50-ton reference designs).
 * Original presentation shapes only; left/right are the figure's own.
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 */
import { model } from '../recipe';

// One line for the main parts, then one per accent.
// oxfmt-ignore
export const mediums = [
  // Long left-arm emitter, twin right arm, sensor-capped head.
  model('agrotera-agt-1a', 'stride', 'taper', 'visor', ['barrel', 'twin'], ['pad', 'slope'], 'jets', 'sensor',
    ['left', 'weapon', [-1, 2, 1], [3, 8, 3], { pitch: -10 }],
    ['crown', 'eye', [2, 1, 0], [2, 2, 2]]),
  // Lean fencer: forked left prod, keel prow and dorsal fin.
  model('aquagladius-aqs-3', 'runner', 'keel', 'mask', ['fork', 'hand'], ['fin', 'pad'], 'fin', 'crest',
    ['back', 'trim', [0, -2, 4], [1.5, 5, 6], { pitch: -20 }],
    ['chest', 'armor', [0, 1, -2], [4, 3, 6], { pitch: 15 }]),
  // Twin shoulder racks under sloped snow-shed louvres.
  model('avalanche-avl-1o', 'braced', 'block', 'hood', ['gauntlet', 'gauntlet'], ['rack', 'rack'], 'jets', 'brow',
    ['top', 'armor', [5, -1, 1], [5, 6, 2], { roll: -12 }, 'pair'],
    ['chest', 'trim', [0, 0, -3], [12, 2, 2]]),
  // Black Hawk: angular beaked torso with swept rear blades.
  model('black-hawk-prime', 'stride', 'wedge', 'beak', ['twin', 'twin'], ['slope', 'slope'], 'jets', 'crest',
    ['back', 'armor', [5, -1, 3], [2, 6, 5], { yaw: 20, roll: -15 }, 'pair'],
    ['crown', 'trim', [0, -1, 0], [1, 4, 3]]),
  // Same family; arm pods and long flank emitters replace the crest fin.
  model('black-hawk-standard-unknown', 'stride', 'wedge', 'beak', ['pod', 'pod'], ['tube', 'tube'], 'jets', 'crest',
    ['back', 'armor', [5, -1, 2], [2, 4, 4], { yaw: 20, roll: -15 }, 'pair'],
    ['left', 'weapon', [-1, 3, 0], [2, 7, 2]],
    ['right', 'weapon', [1, 3, 0], [2, 7, 2]]),
  // One huge centre-chest muzzle; cockpit pushed aside to make room.
  model('blitzkrieg-btz-3f', 'braced', 'slab', 'offset', ['stub', 'stub'], ['guard', 'guard'], 'vent', 'chin',
    ['chest', 'weapon', [0, 4, -1], [5, 8, 5]],
    ['chest', 'frame', [0, 1, -1], [8, 2, 7]]),
  // Pillar-legged fortress with two heavy cannon arms and feed bins.
  model('bombard-bmb-010', 'pillar', 'castle', 'recess', ['barrel', 'barrel'], ['drum', 'drum'], 'hump', 'brow',
    ['top', 'frame', [6, -3, 1], [4, 4, 3], {}, 'pair'],
    ['chest', 'armor', [0, 1, -3], [8, 2, 3]]),
  // Squat hauler: work claws, roll bar and twin exhaust stacks.
  model('buster-bc-xv-haulermech', 'stout', 'block', 'bubble', ['claw', 'claw'], ['none', 'none'], 'tank', 'beacon',
    ['back', 'frame', [6, -1, 4], [1.5, 1.5, 7], {}, 'pair'],
    ['chest', 'trim', [0, 2, 3], [14, 1, 1]]),
  // Centurion: balanced soldier, open left hand, gun right arm,
  // boxed launcher face in the left chest and a ridged helmet.
  model('centurion-cn9-a', 'stride', 'barrel', 'visor', ['hand', 'barrel'], ['pad', 'guard'], 'none', 'brow',
    ['left', 'weapon', [-1, 3, -3], [4, 2, 4]],
    ['chest', 'weapon', [0, 3, -3], [1.5, 3, 1.5]],
    ['crown', 'helmet', [0, 0, 0], [2, 5, 2]]),
  // Trainer: clear canopy, slim legs, paired chest studs.
  model('chameleon-trc-4b', 'runner', 'taper', 'bubble', ['hand', 'gauntlet'], ['slope', 'slope'], 'jets', 'ears',
    ['chest', 'weapon', [5, 2, 2], [1.5, 2.5, 1.5], {}, 'pair'],
    ['crown', 'glint', [0, 1, 0], [3, 2, 1]]),
  // Crab: wide flat carapace, two pincer arms, eye stalks.
  model('crab-crb-20', 'braced', 'saucer', 'recess', ['claw', 'claw'], ['guard', 'guard'], 'hump', 'sensor',
    ['top', 'armor', [0, -1, 1], [16, 8, 2], { pitch: -8 }],
    ['crown', 'eye', [2, 1, 1], [1, 1, 3], { roll: 10 }, 'pair'],
    ['chest', 'weapon', [0, 2, -3], [2, 3, 2]]),
  // Long-limbed climber with a curled tail boom off the hips.
  model('crimson-langur-prime', 'runner', 'taper', 'mask', ['hand', 'barrel'], ['fin', 'fin'], 'jets', 'whip',
    ['hips', 'frame', [0, -5, -2], [1.5, 8, 1.5], { pitch: -35 }],
    ['left', 'weapon', [-1, 3, 0], [2, 4, 2]],
    ['right', 'weapon', [1, 3, 0], [2, 4, 2]]),
  // Heavy left shoulder plate over the emitter arm; gun right arm.
  model('enfield-end-6j-ec', 'stride', 'shield', 'hood', ['gauntlet', 'barrel'], ['guard', 'pad'], 'jets', 'cheeks',
    ['left', 'armor', [-1, 0, 2], [4, 6, 3], { roll: -15 }],
    ['chest', 'weapon', [0, 3, -2], [1.5, 3, 1.5]]),
  // Enforcer: boxy torso, low recessed head, long right gun arm fed by
  // a shoulder drum, heavy brow plate and twin rear jets.
  model('enforcer-enf-4r', 'stride', 'block', 'recess', ['gauntlet', 'barrel'], ['pad', 'drum'], 'jets', 'brow',
    ['left', 'weapon', [-1, 3, -1], [1.5, 3, 1.5]],
    ['chest', 'armor', [0, 1, 3], [10, 2, 2]],
    ['back', 'frame', [4, -2, -2], [2, 2, 4], {}, 'pair']),
  // Enforcer III: same frame, visor slit, sleeved right barrel.
  model('enforcer-iii-enf-6m', 'stride', 'block', 'visor', ['gauntlet', 'barrel'], ['pad', 'drum'], 'jets', 'sensor',
    ['right', 'frame', [1, 2, 0], [3, 7, 3]],
    ['crown', 'eye', [0, 1, 0], [4, 1, 1]],
    ['left', 'weapon', [-1, 3, -1], [1.5, 3, 1.5]]),
  // Mantis-headed wedge with a coil ring on the right arm root.
  model('eris-ers-2h', 'stride', 'wedge', 'mantis', ['hand', 'barrel'], ['rack', 'slope'], 'jets', 'horns',
    ['right', 'weapon', [2, 4, -3], [3, 3, 3]],
    ['top', 'trim', [0, -3, 1], [2, 6, 2]]),
  // Racer: plasma cannon on the right flank, glowing rear vents.
  model('firestorm-unknown', 'runner', 'keel', 'beak', ['twin', 'barrel'], ['vent', 'tube'], 'jets', 'whip',
    ['right', 'weapon', [1, 2, 1], [3, 8, 3], { pitch: -5 }],
    ['back', 'glint', [4, -1, 2], [2, 1, 5], {}, 'pair'],
    ['crown', 'weapon', [0, 2, 0], [1, 3, 1]]),
  // Matched box arms, alert ears and hip-mounted leg pods.
  model('fox-cs-1', 'braced', 'arch', 'hood', ['box', 'box'], ['pad', 'pad'], 'vent', 'ears',
    ['hips', 'weapon', [5, 2, -4], [2, 3, 3], {}, 'pair'],
    ['chest', 'trim', [0, 2, -2], [2, 2, 2]]),
  // Raijin kin: lighter runner with broad wind vanes.
  model('fujin-rjn-301-f', 'runner', 'taper', 'visor', ['gauntlet', 'hand'], ['rack', 'fin'], 'jets', 'crest',
    ['back', 'trim', [5, -1, 2], [1, 7, 4], { roll: -30 }, 'pair'],
    ['right', 'weapon', [1, 2, 2], [2.5, 9, 2.5]]),
  // Knightly heavy: twin-gun arms, tabard plate, raised pauldrons.
  model('galahad-glh-1d', 'pillar', 'castle', 'mask', ['twin', 'twin'], ['guard', 'guard'], 'vent', 'crest',
    ['chest', 'armor', [0, 1, -2], [6, 2, 8]],
    ['top', 'helmet', [8, 0, 1], [3, 5, 2], { roll: -20 }, 'pair']),
  // Buster kin: same cab, one huge right-shoulder cannon.
  model('gauss-buster-militiamech', 'stout', 'block', 'bubble', ['claw', 'hand'], ['none', 'tube'], 'tank', 'beacon',
    ['right', 'weapon', [1, 3, 2], [4, 12, 4]],
    ['back', 'frame', [-6, -1, 4], [1.5, 1.5, 7]]),
  // Slim sniper: no left arm, sensor bar and roof launchers.
  model('ghost-gst-10', 'runner', 'taper', 'visor', ['none', 'gauntlet'], ['tube', 'tube'], 'mast', 'sensor',
    ['crown', 'eye', [0, 1, 0], [5, 1, 1]],
    ['top', 'weapon', [6, 0, 1], [3, 4, 2], {}, 'pair']),
  // Digger: spade ram on the chest, rotary right arm.
  model('gravedigger-gdr-1c', 'braced', 'slab', 'hood', ['gauntlet', 'barrel'], ['pad', 'rack'], 'hump', 'brow',
    ['chest', 'armor', [0, 2, -4], [10, 2, 3], { pitch: -20 }],
    ['crown', 'helmet', [0, -1, 0], [3, 4, 2]]),
  // Eris twin: masked, with a half cowl over the left side.
  model('hel-hl-1', 'stride', 'wedge', 'mask', ['hand', 'barrel'], ['guard', 'slope'], 'jets', 'cowl',
    ['left', 'armor', [-1, 0, 1], [4, 6, 4], { roll: -10 }],
    ['crown', 'trim', [1, 0, 0], [1, 3, 4], { roll: 15 }]),
  // Cat-eared brawler with a swept tail aerial.
  model('hellcat-unknown', 'stride', 'shield', 'beak', ['gauntlet', 'barrel'], ['rack', 'tube'], 'none', 'ears',
    ['back', 'trim', [0, -3, -2], [1.5, 6, 1.5], { pitch: 30 }],
    ['right', 'weapon', [1, 3, 1], [2, 7, 2]]),
  // Hound: deep nose, jaw grille, no left arm.
  model('hellhound-unknown', 'stride', 'keel', 'beak', ['none', 'barrel'], ['rack', 'pad'], 'jets', 'chin',
    ['chest', 'armor', [0, 3, -2], [6, 3, 3], { pitch: 15 }],
    ['right', 'weapon', [1, 3, 0], [1.5, 4, 1.5]]),
  // Hellhound kin: braced, both arms armed, extra roof shell.
  model('hellhound-ii-p-unknown', 'braced', 'keel', 'beak', ['gauntlet', 'barrel'], ['rack', 'tube'], 'none', 'chin',
    ['chest', 'armor', [0, 3, -2], [7, 3, 3], { pitch: 10 }],
    ['right', 'weapon', [1, 3, 1], [2, 8, 2]],
    ['top', 'armor', [0, -1, 1], [12, 8, 2]]),
  // Hunchback: short legs, head tucked low to its left, and the defining
  // oversized hunch over the right shoulder with a square forward muzzle.
  model('hunchback-hbk-4g', 'stout', 'block', 'offset', ['hand', 'hand'], ['pad', 'tower'], 'hump', 'brow',
    ['top', 'armor', [4, 0, 2], [10, 10, 7], { roll: -8 }],
    ['right', 'weapon', [-1, 7, 3], [5, 4, 5]],
    ['crown', 'weapon', [0, 2, 0], [1, 2, 1]]),
  // Hunchback IIC: twin humps either side of a sunken centre cockpit.
  model('hunchback-iic-unknown', 'stout', 'block', 'recess', ['gauntlet', 'gauntlet'], ['tower', 'tower'], 'jets', 'brow',
    ['top', 'armor', [5, 0, 2], [8, 9, 6], { roll: 8 }, 'pair'],
    ['chest', 'weapon', [6, 2, 4], [4, 3, 4], {}, 'pair'],
    ['chest', 'glint', [0, 2, -3], [1.5, 2, 1.5]]),
  // Broad warrior with crest, glass strip and a chest paint band.
  model('huron-warrior-hur-wo-r4l', 'stride', 'slab', 'bridge', ['gauntlet', 'barrel'], ['pad', 'drum'], 'none', 'crest',
    ['left', 'weapon', [-1, 3, -2], [2, 3, 2]],
    ['chest', 'trim', [0, 1, 1], [12, 2, 2]]),
  // Hooded castle with matched cannon arms.
  model('inquisitor-ii-itw-205', 'braced', 'castle', 'mask', ['barrel', 'barrel'], ['pad', 'rack'], 'none', 'cowl',
    ['crown', 'helmet', [0, -1, 1], [3, 4, 3], { pitch: 15 }],
    ['chest', 'armor', [0, 1, -4], [6, 2, 4]]),
  // Engineer: tall legs, turret cab, raised crane boom.
  model('jabberwocky-jaw-65a-engineermech', 'pillar', 'arch', 'turret', ['claw', 'fork'], ['none', 'dish'], 'mast', 'whip',
    ['top', 'frame', [3, -2, 2], [1.5, 1.5, 10], { pitch: -25, roll: -10 }],
    ['chest', 'frame', [0, 2, -3], [4, 3, 3]]),
  // Fast legionary: stub arms, crested helm, flank rotary.
  model('legionnaire-lgn-1x', 'runner', 'taper', 'beak', ['stub', 'stub'], ['pad', 'tube'], 'vent', 'crest',
    ['right', 'weapon', [1, 4, -1], [3, 8, 3]],
    ['chest', 'armor', [0, 1, 0], [6, 2, 8]]),
  // Mismatched: spiked left, odd armour slab, right flank emitter.
  model('mongrel-mgl-t1', 'stride', 'barrel', 'hood', ['barrel', 'hand'], ['spike', 'pad'], 'hump', 'ears',
    ['right', 'weapon', [1, 3, 0], [1.5, 4, 1.5]],
    ['left', 'armor', [-1, 0, 1], [5, 7, 3], { roll: -20 }]),
  // Blade right arm, twin rear nacelles.
  model('nightsky-ngs-4s', 'stride', 'taper', 'visor', ['gauntlet', 'blade'], ['slope', 'slope'], 'jets', 'brow',
    ['back', 'frame', [4, -2, 0], [3, 3, 6], {}, 'pair'],
    ['crown', 'weapon', [0, 2, 0], [1, 2, 1]]),
  // Hunter: dish left, rack right, tall banner on the back.
  model('nobori-nin-prime', 'stride', 'block', 'visor', ['pod', 'twin'], ['dish', 'rack'], 'jets', 'sensor',
    ['back', 'trim', [-4, -1, 6], [0.6, 4, 8]],
    ['crown', 'eye', [0, 1, 0], [3, 1, 1]]),
  // Crow: bird legs, long beak, split tail feathers.
  model('omni-corvis-prime', 'reverse', 'wedge', 'beak', ['twin', 'barrel'], ['slope', 'pad'], 'fin', 'crest',
    ['crown', 'helmet', [0, 3, -1], [2, 4, 2], { pitch: 15 }],
    ['back', 'armor', [3, -3, 0], [2, 6, 1], { yaw: 15, pitch: -20 }, 'pair']),
  // Winged pack with flame plumes; boxed left launcher.
  model('phoenix-px-1r', 'stride', 'arch', 'hood', ['hand', 'barrel'], ['pad', 'spike'], 'wings', 'crest',
    ['back', 'glint', [5, -1, 3], [1, 3, 5], { roll: -25 }, 'pair'],
    ['left', 'weapon', [-1, 3, -1], [3, 2, 2]]),
  // Workhorse: chin guard, right launcher face, single stack.
  model('raider-jl-1', 'stout', 'block', 'recess', ['hand', 'hand'], ['pad', 'rack'], 'tank', 'chin',
    ['right', 'weapon', [1, 3, 0], [4, 3, 4]],
    ['back', 'frame', [-5, -1, 3], [1.5, 1.5, 6]]),
  // Raider kin: gun right arm and a thicker chest plate.
  model('raider-mk-ii-jl-2', 'stout', 'block', 'recess', ['hand', 'barrel'], ['pad', 'pad'], 'tank', 'chin',
    ['back', 'frame', [-5, -1, 3], [1.5, 1.5, 6]],
    ['chest', 'armor', [0, 1, -2], [8, 2, 5], { pitch: 8 }]),
  // Raijin: crested striker, long right-shoulder barrel, drum bar behind.
  model('raijin-rjn-101-x', 'stride', 'taper', 'visor', ['gauntlet', 'hand'], ['rack', 'tube'], 'jets', 'crest',
    ['back', 'trim', [0, -2, 4], [12, 1.5, 1.5]],
    ['right', 'weapon', [1, 2, 2], [2.5, 9, 2.5]]),
  // Raijin II: glass strip, both arms armed, head emitter.
  model('raijin-ii-rjn-200-a', 'stride', 'taper', 'bridge', ['gauntlet', 'gauntlet'], ['rack', 'tube'], 'jets', 'crest',
    ['right', 'weapon', [1, 2, 2], [2.5, 10, 2.5]],
    ['crown', 'weapon', [0, 2, 0], [1, 3, 1]],
    ['back', 'trim', [0, -2, 4], [12, 1.5, 1.5], { pitch: -15 }]),
  // Masked swordsman: flared shoulder plates, horned helm.
  model('ronin-sa-rn', 'stride', 'shield', 'mask', ['hand', 'gauntlet'], ['guard', 'guard'], 'none', 'horns',
    ['top', 'armor', [9, 0, 0], [4, 6, 1], { roll: -30 }, 'pair'],
    ['chest', 'weapon', [6, 2, 2], [2, 2, 2], {}, 'pair']),
  // Pike: long right weapon arm, spine pack, slanted mast.
  model('sarissa-mn1-d', 'stride', 'keel', 'offset', ['hand', 'barrel'], ['pad', 'fin'], 'spine', 'chin',
    ['chest', 'weapon', [-2, 2, -3], [1.5, 3, 1.5]],
    ['crown', 'helmet', [0, 0, 0], [1.5, 6, 1.5], { pitch: -30 }]),
  // Torso-gunned brawler: weapons on both flanks.
  model('shockwave-skw-2f', 'braced', 'slab', 'bridge', ['gauntlet', 'hand'], ['tube', 'rack'], 'vent', 'brow',
    ['right', 'weapon', [1, 4, -1], [3, 7, 3]],
    ['left', 'weapon', [-1, 4, 0], [2, 7, 2]],
    ['chest', 'armor', [0, 1, -1], [10, 2, 3]]),
  // Star fin on the head, diamond chest emblem.
  model('starslayer-sty-2c', 'runner', 'shield', 'visor', ['hand', 'gauntlet'], ['rack', 'tube'], 'jets', 'beacon',
    ['crown', 'trim', [0, 0, 0], [1, 4, 5], { pitch: -10 }],
    ['chest', 'glint', [0, 2, 1], [3, 1, 3], { roll: 45 }]),
  // Wolf: digitigrade legs, ears, rotary right flank, tail.
  model('stormwolf-prime', 'reverse', 'wedge', 'beak', ['stub', 'stub'], ['dish', 'drum'], 'jets', 'ears',
    ['right', 'weapon', [1, 4, 0], [3, 8, 3]],
    ['hips', 'armor', [0, -5, -1], [2, 7, 2], { pitch: -25 }],
    ['crown', 'weapon', [0, 0, 0], [2, 2, 2]]),
  // Bronze giant: pillar legs, chest plate, topknot.
  model('talos-tls-1b', 'pillar', 'barrel', 'mask', ['hand', 'barrel'], ['rack', 'rack'], 'none', 'cowl',
    ['chest', 'armor', [0, 1, -1], [10, 2, 8]],
    ['crown', 'helmet', [0, -1, 1], [2, 2, 4]]),
  // Fan: wide folding plate behind the shoulders.
  model('tessen-tsn-1c', 'stride', 'shield', 'visor', ['pod', 'twin'], ['fin', 'fin'], 'fin', 'sensor',
    ['back', 'trim', [0, -2, 4], [14, 1, 6], { pitch: -15 }],
    ['crown', 'eye', [0, 1, 0], [2, 2, 2]]),
  // Trebuchet: deep forward nose, left launcher arm, and a raised
  // missile box on the right shoulder; beak ridge on the head.
  model('trebuchet-tbt-5n', 'stride', 'keel', 'beak', ['box', 'gauntlet'], ['none', 'rack'], 'none', 'chin',
    ['right', 'weapon', [1, 0, 2], [5, 6, 4], { pitch: -8 }],
    ['left', 'armor', [-1, 1, 1], [3, 5, 2], { roll: -15 }],
    ['crown', 'helmet', [0, 2, -1], [2, 3, 2], { pitch: 20 }]),
  // Bear: short legs, broad slab and a hump of armour.
  model('ursus-unknown', 'stout', 'slab', 'recess', ['box', 'twin'], ['pad', 'pad'], 'hump', 'ears',
    ['chest', 'weapon', [0, 2, -2], [4, 2, 3]],
    ['top', 'armor', [0, -2, 1], [12, 7, 3]]),
  // Ursus kin: jump pack and a split hump.
  model('ursus-ii-unknown', 'stout', 'slab', 'recess', ['box', 'twin'], ['pad', 'pad'], 'jets', 'ears',
    ['top', 'armor', [4, -2, 1], [5, 7, 3], { roll: -10 }, 'pair'],
    ['chest', 'glint', [0, 2, -2], [4, 2, 3]]),
  // Twin cannon arms, angel-wing fins.
  model('uziel-uzl-2s', 'stride', 'taper', 'mask', ['barrel', 'barrel'], ['slope', 'slope'], 'jets', 'horns',
    ['chest', 'weapon', [0, 3, -2], [4, 2, 3]],
    ['back', 'trim', [5, -1, 3], [1, 4, 7], { roll: -20 }, 'pair']),
  // Wendigo: reverse legs, launcher on the head, antler spines.
  model('wendigo-prime', 'reverse', 'barrel', 'hood', ['pod', 'twin'], ['spike', 'spike'], 'hump', 'horns',
    ['crown', 'weapon', [0, 0, 1], [5, 4, 3]],
    ['back', 'frame', [4, -1, 5], [1, 1, 5], { roll: -25 }, 'pair']),
  // Wendigo kin: cannon left arm, small head emitter, chest plate.
  model('wendigo-vp-prime', 'reverse', 'barrel', 'hood', ['barrel', 'twin'], ['spike', 'spike'], 'hump', 'horns',
    ['back', 'frame', [4, -1, 5], [1, 1, 5], { roll: -25 }, 'pair'],
    ['crown', 'weapon', [0, 2, 0], [1, 2, 1]],
    ['chest', 'armor', [0, 1, -1], [8, 2, 5]]),
  // Wendigo kin: right guard, longer antlers, chest brace.
  model('wendigo-xr-prime', 'reverse', 'barrel', 'hood', ['pod', 'twin'], ['spike', 'guard'], 'hump', 'horns',
    ['crown', 'weapon', [0, 0, 1], [5, 4, 3]],
    ['back', 'frame', [4, -1, 5], [1, 1, 6], { roll: -35 }, 'pair'],
    ['chest', 'frame', [0, 2, 0], [12, 1.5, 1.5]]),
] as const;
