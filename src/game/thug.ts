import * as THREE from 'three';
import type { HitPart } from '../engine/weapons';

export interface Fighter {
  group: THREE.Group;
  headGroup: THREE.Group;
  /** Meshes by hit zone. */
  parts: [THREE.Mesh, HitPart][];
  /** Materials that flash white on hit. */
  flash: THREE.MeshLambertMaterial[];
  /** Enemy-highlight surfaces: headwear and sneakers (theme texture goes on jacket/pants). */
  scarf: THREE.Mesh;
  pack: THREE.Mesh;
  jacket: THREE.MeshLambertMaterial;
  pants: THREE.MeshLambertMaterial;
  /** Hip / shoulder pivots for walk cycles and poses: [left, right]. */
  legs: THREE.Group[];
  arms: THREE.Group[];
}

export interface Look {
  skin: number;
  jacket: number;
  pants: number;
  hat: 'beanie' | 'durag' | 'cap' | 'mohawk' | 'bowl' | 'ponytail' | 'buns' | 'bandana';
  /** Myrtle Queens: hoop earrings, lipstick, slimmer build. */
  female?: boolean;
  shades?: boolean;
  chain?: boolean;
  /** Black side stripes (the hero's jumpsuit). */
  stripes?: boolean;
  shoes?: number;
}

// Mixed crew: dark, light and brown skin tones rotate through the gang.
const SKINS = [0x4a2c1d, 0xeac6a2, 0x9b6a43, 0x6b4430, 0xf1d1b5, 0xb5835a];
const JACKETS = [0x1b1b1b, 0x8b1e1e, 0x2d4a7a, 0x34513a, 0x5a3e8a, 0x7a5a2a, 0xdcdcdc];
const PANTS = [0x2b3a55, 0x222222, 0x3d3d46, 0x4a5a78];
const HATS: Look['hat'][] = ['beanie', 'durag', 'cap', 'mohawk', 'cap', 'durag'];

const GIRL_HATS: Look['hat'][] = ['ponytail', 'buns', 'bandana'];
const GIRL_JACKETS = [0xc2185b, 0x6a1b9a, 0x1b1b1b, 0xe0e0e0, 0x00838f];

export const thugLook = (id: number, female = false): Look => ({
  skin: SKINS[(female ? id + 2 : id) % SKINS.length],
  jacket: female ? GIRL_JACKETS[id % GIRL_JACKETS.length] : JACKETS[(id * 3) % JACKETS.length],
  pants: PANTS[id % PANTS.length],
  hat: female ? GIRL_HATS[id % GIRL_HATS.length] : HATS[(id * 5) % HATS.length],
  shades: id % 3 === 1,
  chain: id % 2 === 0,
  female,
});

const BOX = new THREE.BoxGeometry(1, 1, 1);

/** Blocky retro brawler (~1.85 m), facing -z. */
export function buildFighter(look: Look): Fighter {
  const group = new THREE.Group();
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.58;
  group.add(headGroup);
  const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const skin = lam(look.skin), jacket = lam(look.jacket), pants = lam(look.pants), black = lam(0x111111);
  const accent = lam(0xff4655), shoe = lam(look.shoes ?? 0xff4655);
  const parts: [THREE.Mesh, HitPart][] = [];
  const m = (mat: THREE.Material, p: [number, number, number], s: [number, number, number], parent: THREE.Object3D, part?: HitPart) => {
    const o = new THREE.Mesh(BOX, mat);
    o.position.set(...p);
    o.scale.set(...s);
    parent.add(o);
    if (part) parts.push([o, part]);
    return o;
  };
  const pivot = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    group.add(g);
    return g;
  };

  const legs = [-1, 1].map((s) => {
    const hip = pivot(s * 0.12, 0.9);
    m(pants, [0, -0.43, 0], [0.19, 0.86, 0.22], hip, 'legs');
    if (look.stripes) m(black, [s * 0.1, -0.43, 0], [0.02, 0.86, 0.06], hip);
    m(shoe, [0, -0.86, -0.05], [0.2, 0.1, 0.32], hip, 'legs');
    return hip;
  });
  const fw = look.female ? 0.86 : 1;
  m(jacket, [0, 1.17, 0], [0.5 * fw, 0.58, 0.28], group, 'body');
  m(pants, [0, 0.9, 0], [0.46, 0.1, 0.25], group, 'body');
  if (look.stripes) for (const s of [-1, 1]) m(black, [s * 0.255, 1.17, 0], [0.02, 0.58, 0.07], group);
  if (look.chain) m(lam(0xffc83d), [0, 1.25, -0.145], [0.18, 0.2, 0.01], group);
  const arms = [-1, 1].map((s) => {
    const sh = pivot(s * 0.33 * fw, 1.42);
    m(jacket, [0, -0.28, 0], [0.14, 0.56, 0.16], sh, 'body');
    if (look.stripes) m(black, [s * 0.075, -0.28, 0], [0.01, 0.56, 0.045], sh);
    m(skin, [0, -0.62, 0], [0.12, 0.12, 0.13], sh, 'body');
    return sh;
  });

  m(skin, [0, -0.06, 0], [0.12, 0.1, 0.12], headGroup);
  m(skin, [0, 0.12, 0], [0.27, 0.3, 0.27], headGroup, 'head');
  // Angry V brows, scowl, eyes.
  for (const s of [-1, 1]) {
    m(black, [s * 0.065, 0.16, -0.14], [0.05, 0.03, 0.01], headGroup);
    m(black, [s * 0.07, 0.205, -0.14], [0.08, 0.022, 0.01], headGroup).rotation.z = s * 0.4;
  }
  m(look.female ? lam(0xc4142c) : lam(0x3a1a14), [0, 0.04, -0.14], [look.female ? 0.08 : 0.1, 0.025, 0.01], headGroup);
  if (look.shades) m(black, [0, 0.16, -0.145], [0.24, 0.05, 0.01], headGroup);
  if (look.female) {
    const gold = lam(0xffc83d);
    for (const s of [-1, 1]) m(gold, [s * 0.145, 0.0, -0.01], [0.015, 0.09, 0.09], headGroup);
    // Hair cap and sides; the highlight colour goes on the scrunchie / bandana.
    m(black, [0, 0.27, 0.01], [0.29, 0.07, 0.29], headGroup);
    m(black, [0, 0.12, 0.125], [0.29, 0.3, 0.04], headGroup);
    if (look.hat === 'ponytail') m(black, [0, 0.12, 0.2], [0.09, 0.24, 0.09], headGroup).rotation.x = 0.4;
    if (look.hat === 'buns') for (const s of [-1, 1]) m(black, [s * 0.1, 0.32, 0.04], [0.1, 0.1, 0.1], headGroup);
  }
  const hair = look.hat === 'bowl' ? black : accent;
  const scarf =
    look.hat === 'ponytail' ? m(hair, [0, 0.25, 0.17], [0.11, 0.05, 0.05], headGroup)
    : look.hat === 'buns' ? m(hair, [0, 0.25, 0], [0.3, 0.04, 0.3], headGroup)
    : look.hat === 'bandana' ? m(hair, [0, 0.22, 0], [0.295, 0.07, 0.295], headGroup)
    : look.hat === 'beanie' ? m(hair, [0, 0.3, 0], [0.29, 0.12, 0.29], headGroup)
    : look.hat === 'durag' ? m(hair, [0, 0.27, 0.01], [0.28, 0.08, 0.28], headGroup)
    : look.hat === 'cap' ? m(hair, [0, 0.28, 0.05], [0.29, 0.07, 0.38], headGroup)
    : look.hat === 'mohawk' ? m(hair, [0, 0.33, 0.02], [0.05, 0.12, 0.26], headGroup)
    : m(hair, [0, 0.25, 0.02], [0.29, 0.1, 0.3], headGroup);
  if (look.hat === 'durag') m(hair, [0, 0.12, 0.17], [0.08, 0.2, 0.03], headGroup);
  if (look.hat === 'bowl') m(black, [0, 0.2, 0.06], [0.29, 0.16, 0.2], headGroup);
  const pack = legs[1].children[legs[1].children.length - 1] as THREE.Mesh;
  for (const leg of legs) (leg.children[leg.children.length - 1] as THREE.Mesh).material = shoe;
  return { group, headGroup, parts, flash: [skin, jacket, pants], scarf, pack, jacket, pants, legs, arms };
}