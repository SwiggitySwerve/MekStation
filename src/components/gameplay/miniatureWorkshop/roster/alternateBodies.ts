/** Alternate-body lane: a second tonnage of an existing chassis name and
 * configuration, sculpted as its own body rather than a resized relative.
 * Original presentation shapes only; left and right are the figure's own.
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 */
import { model } from '../recipe';

// One line for the main parts, then one per accent.
// oxfmt-ignore
export const alternateBodies = [
  // Blackjack 50t omni: bulky gun pods without forearms, guarded shoulders, torso MG studs.
  model('blackjack-bj2-o', 'braced', 'slab', 'hood', ['pod', 'pod'], ['guard', 'guard'], 'jets', 'cheeks',
    ['chest', 'weapon', [6, 2, -1], [1.5, 3, 1.5], {}, 'pair'],
    ['top', 'armor', [0, -1, 1], [14, 5, 2], { pitch: 8 }]),
  // Centurion 55t: shield chest, launcher rack over the left torso, shrouded right cannon.
  model('centurion-cn10-b', 'stride', 'shield', 'hood', ['hand', 'barrel'], ['rack', 'pad'], 'vent', 'cheeks',
    ['right', 'frame', [1, 3, 0], [4, 6, 4]],
    ['chest', 'weapon', [2, 2, -2], [1.5, 2.5, 1.5], {}, 'pair']),
  // Crossbow 60t: lean launcher arms, keel prow and a long right-torso cannon.
  model('crossbow-crs-6b', 'stride', 'keel', 'visor', ['box', 'box'], ['pad', 'none'], 'vent', 'sensor',
    ['chest', 'weapon', [5, 3, 1], [2, 6, 2]],
    ['top', 'trim', [0, -2, 1], [12, 3, 2]]),
  // Firestarter 45t omni: heavier wedge, long laser arms, a vented right shoulder and paired chest nozzles.
  model('firestarter-fs9-o', 'stride', 'wedge', 'hood', ['barrel', 'barrel'], ['slope', 'vent'], 'jets', 'chin',
    ['right', 'weapon', [2, 3, -2], [2, 3, 2]],
    ['chest', 'weapon', [3, 2, -3], [2, 2, 2], {}, 'pair']),
  // Flea 15t: keel-bodied sprinter, stub left arm, visor eye and jump jets.
  model('flea-fle-14', 'runner', 'keel', 'visor', ['stub', 'gauntlet'], ['none', 'none'], 'jets', 'sensor',
    ['crown', 'eye', [0, 1, 0], [3, 1, 1]]),
  // Galahad 60t: arched torso, pulse barrels, a left laser stub and a right cluster block.
  model('galahad-2', 'pillar', 'arch', 'recess', ['barrel', 'barrel'], ['slope', 'slope'], 'hump', 'crest',
    ['chest', 'weapon', [-5, 2, 1], [1.5, 3, 1.5]],
    ['chest', 'weapon', [5, 2, -1], [3, 2, 1.5]],
    ['crown', 'helmet', [0, 0, 1], [5, 4, 2]]),
  // Gladiator 55t: rounded soldier with open hands, forearm lasers and a plume crest.
  model('gladiator-gld-1r', 'stride', 'barrel', 'hood', ['hand', 'hand'], ['pad', 'pad'], 'none', 'crest',
    ['left', 'weapon', [-1, 3, -2], [2, 4, 2]],
    ['right', 'weapon', [1, 4, -1], [3, 8, 3]]),
  // Griffin 60t: blocky early frame, ringed right cannon and a heavy back plate.
  model('griffin-grf-1a', 'braced', 'block', 'hood', ['hand', 'barrel'], ['guard', 'tube'], 'jets', 'cheeks',
    ['right', 'trim', [2, 4, -2], [4, 2, 4]],
    ['back', 'armor', [0, -2, 0], [12, 3, 7]]),
  // Harvester 40t: drum-reel left arm, hoist mast on the right shoulder, cab bridge.
  model('harvester-hvr-199-agromech', 'stout', 'barrel', 'bridge', ['box', 'hand'], ['guard', 'none'], 'tank', 'beacon',
    ['left', 'frame', [-1, 6, -4], [6, 3, 3]],
    ['right', 'trim', [1, 0, 3], [2, 2, 5]]),
  // Harvester Ant 20t: keeled armed bug, flank gun tubes and a chin launcher box.
  model('harvester-ant-kic-3m-agromech-mg', 'spider', 'keel', 'visor', ['none', 'none'], ['tube', 'tube'], 'none', 'chin',
    ['chest', 'weapon', [0, 2, -1], [3, 3, 2]]),
  // JagerMech 70t: sloped shoulders, short snub muzzles on both arms and a spotter mast.
  model('jagermech-jm7-c3bs', 'braced', 'castle', 'visor', ['pod', 'pod'], ['slope', 'slope'], 'mast', 'sensor',
    ['left', 'weapon', [-1, 5, 0], [3, 4, 3]],
    ['right', 'weapon', [1, 5, 0], [3, 4, 3]],
    ['chest', 'weapon', [0, 2, 0], [2, 2, 2]]),
  // Lumberjack 70t: offset cab, hand and hoist left, long saw bar on the right.
  model('lumberjack-lm4-c', 'stout', 'slab', 'offset', ['hand', 'blade'], ['none', 'guard'], 'mast', 'beacon',
    ['right', 'frame', [1, 7, -3], [2, 10, 4]],
    ['left', 'trim', [-1, 1, 3], [2, 2, 5]]),
  // Malice 105t: arched superheavy, mantis head, long barrels and twin torso emitters.
  model('malice-mal-y-sh-risc', 'pillar', 'arch', 'mantis', ['barrel', 'barrel'], ['tube', 'tube'], 'vent', 'whip',
    ['chest', 'weapon', [5, 3, 1], [2.5, 6, 2.5], {}, 'pair'],
    ['top', 'frame', [0, -2, 1], [16, 4, 2]]),
  // Peacekeeper 95t: shield chest, ringed right cannon, left torso laser, right torso rifle.
  model('peacekeeper-pkp-1a', 'pillar', 'shield', 'hood', ['barrel', 'barrel'], ['guard', 'rack'], 'jets', 'crest',
    ['right', 'trim', [2, 3, -1], [5, 3, 5]],
    ['chest', 'weapon', [-5, 3, 1], [2, 5, 2]],
    ['chest', 'weapon', [5, 3, -1], [3, 5, 3]]),
  // Rifleman 50t: lighter taper body, bare gun arms and a small radar mast.
  model('rifleman-rfl-1n', 'stride', 'taper', 'recess', ['twin', 'twin'], ['none', 'none'], 'mast', 'sensor',
    ['top', 'frame', [0, -2, 2], [5, 1, 4], { pitch: -25 }]),
  // Shadow Hawk 50t: rounded early body, two hands, chest-mounted autocannon.
  model('shadow-hawk-shd-1r', 'stride', 'barrel', 'hood', ['hand', 'hand'], ['tube', 'pad'], 'jets', 'cheeks',
    ['chest', 'weapon', [-5, 4, 1], [2.5, 6, 2.5]],
    ['right', 'weapon', [1, 3, -2], [1.5, 3, 1.5]]),
  // Stalker 75t: canopy saucer, mixed pod and box arms, drum and rack shoulders.
  model('stalker-stk-4p', 'braced', 'saucer', 'bubble', ['pod', 'box'], ['drum', 'rack'], 'none', 'cheeks',
    ['chest', 'weapon', [6, 3, 1], [3, 4, 3], {}, 'pair']),
  // Viper 75t: beaked wedge, open hands, stacked right-torso lasers, left arm gun.
  model('viper-2', 'stride', 'wedge', 'beak', ['hand', 'hand'], ['pad', 'guard'], 'jets', 'horns',
    ['chest', 'weapon', [5, 3, 2], [2, 6, 2]],
    ['chest', 'weapon', [5, 3, -1], [2, 6, 2]],
    ['left', 'weapon', [-1, 3, -2], [1.5, 3, 1.5]]),
  // Warlord 75t: castle torso on a striding frame, gauntlets with long forearm cannons.
  model('warlord-blr-2xc', 'stride', 'castle', 'hood', ['gauntlet', 'gauntlet'], ['guard', 'guard'], 'vent', 'crest',
    ['left', 'weapon', [-1, 4, -1], [3, 7, 3]],
    ['right', 'weapon', [1, 4, -1], [3, 7, 3]],
    ['chest', 'weapon', [2, 2, 0], [1.5, 2, 1.5], {}, 'pair']),
] as const;
