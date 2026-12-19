import * as THREE from 'three';
import type { Input } from './input';
import { RUN_SPEED, type Player } from './player';
import type { Fx } from './fx';
import { sfx } from './audio';

export type HitPart = 'head' | 'body' | 'legs';

/** Attached to bot hitbox meshes via userData so weapons can resolve damage. */
export interface Hittable {
  hitPart: HitPart;
  ownerId: number;
}

export interface ShotResult {
  ownerId: number | null;
  part: HitPart | null;
  damage: number;
  weapon: string;
  knife?: 'light' | 'heavy';
  /** Additional thug caught in the same firecracker blast (doesn't count as another shot fired). */
  extra?: boolean;
}

type Part = [number, number, number, number, number, number, number];

interface GunSpec {
  name: string;
  auto: boolean;
  rate: number;
  mag: number;
  reload: number;
  equip: number;
  /** Run speed while holding (m/s). */
  run: number;
  dmg: Record<HitPart, number>;
  /** Per-shot vertical climb in degrees. */
  pattern: number[];
  maxPitch: number;
  /** Standing first-shot error in degrees. */
  base: number;
  alt: 'zoom' | 'burst' | 'none';
  /** Area damage: linear falloff from max (at the hit) to min at r metres. */
  splash?: { r: number; max: number; min: number };
  /** Nunchucks: the viewmodel whips forward on every strike. */
  flail?: boolean;
  pitch: number;
  model: Part[];
}

const SKIN = 0xe0ac69;
// Every viewmodel shows the hero's yellow sleeve with its black stripe.
const SLEEVE: Part[] = [
  [0.075, 0.08, 0.1, 0, -0.005, 0.07, SKIN], [0.1, 0.1, 0.36, 0.01, -0.03, 0.3, 0xffd400], [0.02, 0.102, 0.36, 0.055, -0.03, 0.3, 0x111111],
];

const NUNCHUCKS: GunSpec = {
  name: 'Nunchucks', auto: true, rate: 8, mag: Infinity, reload: 0, equip: 0.9, run: 5.6,
  dmg: { head: 150, body: 40, legs: 30 }, flail: true,
  pattern: [0, 0.2, 0.4, 0.55, 0.65, 0.7, 0.65, 0.55, 0.4, 0.3, 0.2], maxPitch: 5, base: 0, alt: 'zoom', pitch: 1,
  // Held stick + ferrule; the free stick and chain are rigged separately so they can whip and fly.
  model: [[0.035, 0.035, 0.26, 0, 0, 0, 0x1a1a1a], [0.04, 0.04, 0.02, 0, 0, -0.12, 0xffc83d], ...SLEEVE],
};
/** Targets nearer than this get whipped; anything farther gets the boomerang throw. */
const WHIP_RANGE = 4;
const THROW_RANGE = 35;

const FIRECRACKERS: GunSpec = {
  name: 'Firecrackers', auto: false, rate: 1.3, mag: 3, reload: 2.3, equip: 0.9, run: 5.4,
  dmg: { head: 0, body: 0, legs: 0 }, splash: { r: 4.5, max: 160, min: 35 },
  pattern: [2.5], maxPitch: 5, base: 0.6, alt: 'none', pitch: 0.6,
  model: [
    [0.11, 0.14, 0.11, 0, 0.02, -0.04, 0xd7141a], [0.015, 0.015, 0.08, 0, 0.1, -0.1, 0x3a2a1a],
    [0.115, 0.03, 0.115, 0, 0.04, -0.04, 0xffc83d], [0.04, 0.17, 0.04, 0.06, 0.02, -0.08, 0xb01015], [0.04, 0.15, 0.04, -0.06, 0.01, -0.06, 0xb01015],
    ...SLEEVE,
  ],
};
const DEG = Math.PI / 180;
const CAMERA_KICK = 0.4;
const HOME = new THREE.Vector3(0.2, -0.19, -0.5);
const ADS_HOME = new THREE.Vector3(0, -0.125, -0.32);

function buildModel(parts: Part[], group: THREE.Group) {
  for (const [w, h, d, x, y, z, c] of parts) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: c, depthTest: false }));
    m.position.set(x, y, z);
    m.renderOrder = 999;
    group.add(m);
  }
}

class Gun {
  ammo: number;
  reloading = 0;
  shotIndex = 0;
  recoilPitch = 0;
  recoilYaw = 0;
  ads = false;
  private adsT = 0;
  private burst = 0;
  private cooldown = 0;
  private sinceShot = 1;
  private emptyClicked = false;
  private vmKick = 0;
  readonly vm = new THREE.Group();
  private readonly model = new THREE.Group();
  private readonly muzzle = new THREE.Object3D();
  private readonly flash: THREE.Mesh;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pending: { t: number; at: THREE.Vector3; res?: ShotResult & { miss?: boolean } }[] = [];
  /** Nunchucks rig: the free stick hangs from the chain pivot; `held` is the stick in hand. */
  private readonly chain = new THREE.Group();
  private readonly held = new THREE.Group();
  private whipT = 0;
  /** Seconds until a thrown nunchuck is back in hand. */
  private thrown = 0;

  constructor(readonly spec: GunSpec, private camera: THREE.PerspectiveCamera, private fx: Fx) {
    this.ammo = spec.mag;
    const tip = spec.flail ? -0.14 : spec.model[1][5] - spec.model[1][2] / 2;
    if (spec.flail) {
      buildModel(spec.model.slice(0, 2), this.held);
      buildModel(spec.model.slice(2), this.model);
      const free = new THREE.Group();
      buildModel([[0.012, 0.012, 0.06, 0, 0, -0.03, 0xaaaaaa], [0.04, 0.04, 0.02, 0, 0, -0.065, 0xffc83d], [0.035, 0.035, 0.26, 0, 0, -0.2, 0x2a2a2a]], free);
      this.chain.add(free);
      this.chain.position.set(0, 0.006, -0.13);
      this.held.add(this.chain);
      this.model.add(this.held);
    } else buildModel(spec.model, this.model);
    this.model.scale.setScalar(0.8);
    this.flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xffe27a, depthTest: false }));
    this.flash.renderOrder = 1000;
    this.flash.visible = false;
    this.flash.position.set(0, 0.012, tip);
    this.muzzle.position.set(0, 0.012, tip);
    this.model.add(this.flash, this.muzzle);
    this.vm.add(this.model);
  }

  reset() {
    this.ammo = this.spec.mag;
    this.pending.length = 0;
    this.thrown = this.whipT = 0;
    this.reloading = this.burst = this.shotIndex = this.recoilPitch = this.recoilYaw = 0;
    this.ads = false;
  }

  /** Movement and firing error in degrees. */
  spreadParts(player: Player) {
    const hs = player.horizontalSpeed;
    let move = Math.max(0, Math.min(1, (hs - 1.3) / (this.spec.run - 1.3))) * 5;
    if (!player.grounded) move += 9;
    let fire = this.spec.base + (this.shotIndex >= 2 ? Math.min((this.shotIndex - 1) * 0.3, 2.5) : 0);
    if (this.burst > 0) fire += 2.2;
    const k = (player.crouch > 0.5 ? 0.85 : 1) * (this.ads ? 0.8 : 1);
    return { move: move * k, fire: fire * k };
  }

  startReload() {
    if (this.reloading > 0 || this.ammo === this.spec.mag || !Number.isFinite(this.spec.mag)) return;
    this.reloading = this.spec.reload;
    this.burst = 0;
    sfx.reload(this.spec.reload);
  }

  update(dt: number, input: Input, player: Player, targets: THREE.Object3D[], ready: boolean): ShotResult[] {
    const shots: ShotResult[] = [];
    const s = this.spec;
    this.cooldown -= dt;
    this.sinceShot += dt;
    if (this.sinceShot > (1 / s.rate) * 1.6 && this.burst === 0) {
      const k = Math.exp(-9 * dt);
      this.recoilPitch *= k;
      this.recoilYaw *= k;
      this.shotIndex = Math.max(0, this.shotIndex - dt * 30);
    }
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        this.reloading = 0;
        this.ammo = s.mag;
        this.shotIndex = 0;
      }
    } else if (ready && input.hit('reload')) this.startReload();

    const wasAds = this.ads;
    this.ads = ready && s.alt === 'zoom' && input.down('alt') && this.reloading === 0 && player.alive;
    if (this.ads !== wasAds) sfx.ads(this.ads);
    if (ready && s.alt === 'burst' && input.hit('alt') && this.cooldown <= 0 && !this.reloading && !this.burst) this.burst = 3;
    if (!input.down('fire')) this.emptyClicked = false;

    let want = ready && (this.burst > 0 || (s.auto ? input.down('fire') : input.hit('fire')));
    while (want && player.alive && this.reloading === 0 && this.cooldown <= 0 && this.thrown <= 0) {
      if (this.ammo === 0) {
        if (!this.emptyClicked) sfx.empty();
        this.emptyClicked = true;
        this.startReload();
        break;
      }
      shots.push(...this.fire(player, targets));
      if (this.burst > 0) {
        this.burst--;
        this.cooldown = Math.max(this.cooldown, -dt) + (this.burst ? 0.06 : 0.45);
      } else this.cooldown = Math.max(this.cooldown, -dt) + 1 / s.rate;
      want = this.burst > 0 || (s.auto && input.down('fire'));
    }

    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 16);
    this.vmKick = Math.max(0, this.vmKick - dt * 12);
    const dip = this.reloading > 0 ? Math.sin((1 - this.reloading / s.reload) * Math.PI) * 0.15 : 0;
    this.vm.position.lerpVectors(HOME, ADS_HOME, this.adsT);
    this.vm.position.y -= dip;
    this.vm.position.z += this.vmKick * 0.05 * (1 - this.adsT * 0.6);
    this.vm.rotation.x = this.vmKick * 0.08 + dip * 2;
    if (s.flail) {
      // Whip: the free stick swings up over the knuckles and snaps out along the aim, then drops back to hang.
      this.whipT = Math.max(0, this.whipT - dt * 6);
      const p = 1 - this.whipT;
      const sway = Math.sin(performance.now() / 260) * 0.12;
      this.chain.rotation.x = this.whipT > 0 ? (p < 0.35 ? 2.4 * (1 - p / 0.35) : -1.35 * ((p - 0.35) / 0.65)) : -1.35 + sway;
      const reach = this.whipT > 0 ? Math.sin(Math.min(1, p / 0.6) * Math.PI) : 0;
      this.chain.position.z = -0.13 - reach * 0.3;
      this.chain.scale.z = 1 + reach * 1.6;
      this.held.rotation.set(-reach * 0.25, reach * 0.35, 0);
      this.held.visible = this.thrown <= 0;
    }
    this.flash.visible = !s.flail && this.sinceShot < 0.035;
    if (this.flash.visible) this.flash.rotation.z = Math.random() * Math.PI;
    return shots;
  }

  private fire(player: Player, targets: THREE.Object3D[]): ShotResult[] {
    const { move, fire } = this.spreadParts(player);
    const spread = (move + fire) * DEG;
    const euler = new THREE.Euler(player.pitch + this.recoilPitch * DEG, player.yaw + this.recoilYaw * DEG, 0, 'YXZ');
    const r = Math.tan(Math.sqrt(Math.random()) * spread);
    const a = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -1).applyEuler(euler).normalize();

    const range = this.spec.splash ? 60 : this.spec.flail ? THROW_RANGE : 300;
    this.raycaster.set(this.camera.position, dir);
    this.raycaster.far = range;
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const end = hit ? hit.point.clone() : this.camera.position.clone().addScaledVector(dir, range);
    const from = this.muzzle.getWorldPosition(new THREE.Vector3());

    // Recoil advances after the shot so the first bullet goes exactly where aimed.
    const i = Math.floor(this.shotIndex);
    const p = this.spec.pattern;
    const k = this.ads ? 0.85 : 1;
    this.recoilPitch = Math.min(this.spec.maxPitch, this.recoilPitch + (p[i] ?? p[p.length - 1]) * k);
    if (i >= 6) this.recoilYaw += Math.sin(i * 0.55) * 0.55 * k;
    this.shotIndex += 1;
    this.sinceShot = 0;
    if (Number.isFinite(this.spec.mag)) this.ammo--;
    this.vmKick = 1;
    if (this.spec.splash) {
      sfx.toss();
      // Detonate just short of the surface so the blast's line-of-sight checks start in open air.
      const at = hit ? end.addScaledVector(dir, -0.3) : end;
      this.pending.push({ t: this.fx.projectile(from, at, 'firecracker'), at });
      return [];
    }

    const h = hit?.object.userData as Partial<Hittable> | undefined;
    const res: ShotResult =
      h?.hitPart !== undefined && h.ownerId !== undefined
        ? { ownerId: h.ownerId, part: h.hitPart, damage: this.spec.dmg[h.hitPart], weapon: this.spec.name }
        : { ownerId: null, part: null, damage: 0, weapon: this.spec.name };
    if (hit && hit.distance <= WHIP_RANGE) {
      // Close: whip the free stick straight into the target.
      this.whipT = 1;
      sfx.chuck(this.shotIndex === 1);
      this.landed(res, end);
      return [res];
    }
    // Far: the nunchucks fly out spinning, strike, and boomerang back into the hand; no new throw until caught.
    const out = this.fx.projectile(from, end, 'chuck', () => this.muzzle.getWorldPosition(new THREE.Vector3()));
    this.thrown = out * 2;
    sfx.whirl(out);
    this.pending.push({ t: out, at: end, res: { ...res, ...(hit ? {} : { miss: true }) } });
    return [];
  }

  private landed(res: ShotResult, at: THREE.Vector3) {
    if (res.ownerId !== null) this.fx.impact(at, res.part === 'head' ? 0xffffff : 0xff4655, 0.25);
    else this.fx.impact(at);
  }

  /** Lands thrown nunchucks and detonates firecrackers: falloff damage to every thug in radius that isn't behind a wall. */
  explode(dt: number, targets: THREE.Object3D[]): ShotResult[] {
    const out: ShotResult[] = [];
    const sp = this.spec.splash;
    this.thrown = Math.max(0, this.thrown - dt);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if ((p.t -= dt) > 0) continue;
      this.pending.splice(i, 1);
      if (p.res) {
        const { miss, ...res } = p.res;
        if (!miss) {
          this.landed(res, p.at);
          sfx.chuck(false);
        }
        out.push(res);
        continue;
      }
      if (!sp) continue;
      this.fx.boom(p.at, sp.r * 0.6, 0xffaa33, 18);
      sfx.crackle();
      const near = new Map<number, { d: number; c: THREE.Vector3 }>();
      for (const o of targets) {
        const id = (o.userData as Partial<Hittable>).ownerId;
        if (id === undefined) continue;
        const c = o.getWorldPosition(new THREE.Vector3());
        const d = c.distanceTo(p.at);
        if (d < sp.r && d < (near.get(id)?.d ?? Infinity)) near.set(id, { d, c });
      }
      const first = out.length;
      for (const [id, { d, c }] of near) {
        this.raycaster.set(p.at, c.sub(p.at).normalize());
        this.raycaster.far = d;
        if (this.raycaster.intersectObjects(targets, false).some((x) => (x.object.userData as Partial<Hittable>).ownerId === undefined)) continue;
        const k = Math.min(1, Math.max(0, d - 0.7) / (sp.r - 0.7));
        out.push({ ownerId: id, part: 'body', damage: Math.round(sp.max - (sp.max - sp.min) * k), weapon: this.spec.name, extra: out.length > first });
      }
      if (out.length === first) out.push({ ownerId: null, part: null, damage: 0, weapon: this.spec.name });
    }
    return out;
  }
}

class Knife {
  readonly vm = new THREE.Group();
  private readonly fists: THREE.Group[] = [];
  private readonly swing = [0, 0];
  private cooldown = 0;
  private next = 0;
  private combo = 0;
  private sinceJab = 9;
  private windup = -1;
  private lunge = 0;
  kickPitch = 0;
  kickYaw = 0;
  private readonly raycaster = new THREE.Raycaster();

  constructor(private camera: THREE.PerspectiveCamera, private fx: Fx) {
    // Kung fu fists: taped knuckles, yellow sleeves with the black stripe.
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      const parts: Part[] = [
        [0.09, 0.09, 0.1, 0, 0, 0, SKIN], [0.092, 0.03, 0.02, 0, 0.02, -0.05, 0xf2efe6],
        [0.11, 0.11, 0.42, 0, -0.01, 0.25, 0xffd400], [0.02, 0.112, 0.42, s * 0.05, -0.01, 0.25, 0x111111],
      ];
      buildModel(parts, g);
      g.userData.home = new THREE.Vector3(s * 0.2, 0, 0);
      g.position.copy(g.userData.home);
      g.rotation.set(0.15, -s * 0.18, s * 0.1);
      this.fists.push(g);
      this.vm.add(g);
    }
    this.vm.position.set(0, -0.22, -0.42);
  }

  /**
   * Hold fire: Wing Chun-style chain punches (~12/s, alternating fists on the centerline) with an "a-ta-ta-ta" chant.
   * Alt: one-inch punch — the right fist coils back trembling, then detonates forward with a shockwave.
   */
  update(dt: number, input: Input, player: Player, targets: THREE.Object3D[], ready: boolean): ShotResult[] {
    this.cooldown -= dt;
    this.sinceJab += dt;
    for (let i = 0; i < 2; i++) this.swing[i] = Math.max(0, this.swing[i] - dt * 8);
    this.lunge = Math.max(0, this.lunge - dt * 3);
    this.kickPitch *= Math.exp(-dt * 18);
    this.kickYaw *= Math.exp(-dt * 18);
    const out: ShotResult[] = [];
    if (this.combo >= 6 && this.sinceJab > 0.25) sfx.kiai(false);
    if (this.sinceJab > 0.25) this.combo = 0;
    if (this.windup >= 0 && (this.windup -= dt) < 0) {
      this.lunge = 1;
      this.swing[1] = 1;
      this.kickPitch = 0.05;
      out.push(this.strike(player, targets, true));
    }
    if (ready && player.alive && this.cooldown <= 0 && this.windup < 0) {
      if (input.down('fire')) {
        const i = this.next;
        this.next ^= 1;
        this.swing[i] = 1;
        this.cooldown = 0.085;
        if (this.combo++ % 6 === 0) sfx.chant(5);
        this.sinceJab = 0;
        sfx.jab();
        this.kickPitch += 0.006;
        this.kickYaw = (i ? -1 : 1) * 0.008;
        this.streak(player, i ? 1 : -1, 1.7);
        out.push(this.strike(player, targets, false));
      } else if (input.down('alt')) {
        this.windup = 0.28;
        this.cooldown = 0.9;
        sfx.knife(true);
        sfx.kiai(true);
      }
    }
    const coil = this.windup >= 0 ? 1 - this.windup / 0.28 : 0;
    const shake = coil * 0.012 * Math.sin(performance.now() / 9);
    this.fists.forEach((g, i) => {
      const k = Math.sin(Math.min(1, this.swing[i]) * Math.PI * 0.5);
      const hx = g.userData.home.x as number;
      g.position.copy(g.userData.home);
      // Straight punch converges on the centerline; the coiled fist pulls back to the chest.
      g.position.x += -hx * k * 0.8 + (i === 1 ? shake - coil * 0.08 : 0);
      g.position.y += k * 0.04 + (i === 1 ? shake : 0);
      g.position.z += -k * (i === 1 && this.lunge > 0 ? 0.6 : 0.42) + (i === 1 ? coil * 0.14 : 0);
      g.rotation.z = (i ? 1 : -1) * (0.1 - k * 0.6);
    });
    this.vm.position.y = -0.22 + Math.sin(performance.now() / 300) * 0.006;
    this.vm.position.z = -0.42 - this.lunge * 0.08;
    return out;
  }

  /** Speed line from beside the fist to the punch's end point. */
  private streak(player: Player, side: number, len: number) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
    const from = new THREE.Vector3(side * 0.12, -0.1, -0.35).applyQuaternion(q).add(this.camera.position);
    const to = new THREE.Vector3(side * 0.02, -0.02, -len).applyQuaternion(q).add(this.camera.position);
    this.fx.tracer(from, to, 0xfff2a8, 0.05);
  }

  /** Several short rays in a small cone so melee isn't pixel-precise. */
  private strike(player: Player, targets: THREE.Object3D[], heavy: boolean): ShotResult {
    const euler = new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ');
    let wall: THREE.Vector3 | null = null;
    if (heavy) for (const s of [-1, 0, 1]) this.streak(player, s * 0.6, 2.4);
    for (const [ox, oy] of [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.06], [0, -0.07]]) {
      const dir = new THREE.Vector3(ox, oy, -1).applyEuler(euler).normalize();
      this.raycaster.set(this.camera.position, dir);
      this.raycaster.far = heavy ? 2.4 : 2.2;
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      const h = hit?.object.userData as Partial<Hittable> | undefined;
      if (h?.ownerId !== undefined && h.hitPart) {
        this.fx.impact(hit!.point, 0xffd400, 0.3);
        if (heavy) this.fx.boom(hit!.point, 1.4, 0xffd400, 12);
        return { ownerId: h.ownerId, part: h.hitPart, damage: heavy ? 120 : 25, weapon: 'Fists', knife: heavy ? 'heavy' : 'light' };
      }
      if (hit && !wall) wall = hit.point;
    }
    if (wall) {
      this.fx.impact(wall, 0xd8d0c0);
      sfx.knifeWall();
    }
    return { ownerId: null, part: null, damage: 0, weapon: 'Fists', knife: heavy ? 'heavy' : 'light' };
  }
}

/** Primary (Nunchucks), secondary (Firecrackers) and melee (Fists) with Valorant-style switching. */
export class Arsenal {
  readonly guns: Gun[];
  readonly knife: Knife;
  slot = 0;
  private equipT = 0;
  private equipMax = 1;
  private inspectT = 0;
  private readonly holder = new THREE.Group();

  constructor(camera: THREE.PerspectiveCamera, fx: Fx) {
    this.guns = [new Gun(NUNCHUCKS, camera, fx), new Gun(FIRECRACKERS, camera, fx)];
    this.knife = new Knife(camera, fx);
    this.holder.add(this.guns[0].vm, this.guns[1].vm, this.knife.vm);
    camera.add(this.holder);
    this.show();
  }

  get gun(): Gun | null {
    return this.slot < 2 ? this.guns[this.slot] : null;
  }

  get name() {
    return this.gun?.spec.name ?? 'Fists';
  }

  /** Movement speed multiplier relative to knife run speed. */
  get runScale() {
    const g = this.gun;
    return g ? (g.spec.run * (g.ads ? 0.76 : 1)) / RUN_SPEED : 1;
  }

  get zoom() {
    return this.gun?.ads ? 1.25 : 1;
  }

  spreadParts(player: Player) {
    return this.gun?.spreadParts(player) ?? { move: 0, fire: 0 };
  }

  reset() {
    for (const g of this.guns) g.reset();
    this.slot = 0;
    this.equipT = 0;
    this.show();
  }

  equip(slot: number) {
    if (slot === this.slot) return;
    const g = this.gun;
    if (g) {
      g.reloading = 0;
      g.ads = false;
    }
    this.slot = slot;
    this.equipMax = this.equipT = this.gun?.spec.equip ?? 0.75;
    this.inspectT = 0;
    sfx.equip(slot === 2, this.equipMax);
    this.show();
  }

  update(dt: number, input: Input, player: Player, targets: THREE.Object3D[]): ShotResult[] {
    if (player.alive) {
      if (input.hit('primary')) this.equip(0);
      if (input.hit('secondary')) this.equip(1);
      if (input.hit('melee')) this.equip(2);
      if (input.hit('next')) this.equip((this.slot + 1) % 3);
      if (input.hit('prev')) this.equip((this.slot + 2) % 3);
      if (input.hit('inspect') && !this.gun?.reloading) this.inspectT = 2.2;
    }
    if (input.down('fire') || input.down('alt') || input.hit('reload')) this.inspectT = 0;
    this.equipT = Math.max(0, this.equipT - dt);
    this.inspectT = Math.max(0, this.inspectT - dt);
    const ready = this.equipT === 0;
    const g = this.gun;
    const shots = g ? g.update(dt, input, player, targets, ready) : this.knife.update(dt, input, player, targets, ready);
    for (const gun of this.guns) shots.push(...gun.explode(dt, targets));
    player.kickPitch = g ? g.recoilPitch * CAMERA_KICK * DEG : this.knife.kickPitch;
    player.kickYaw = g ? g.recoilYaw * CAMERA_KICK * DEG : this.knife.kickYaw;

    // Equip flair, t: 0 → 1. Weapons rise then get snapped into stance; fists pop up with a fighter's wobble.
    const t = 1 - this.equipT / this.equipMax;
    const rise = Math.pow(1 - Math.min(1, t / 0.45), 2);
    const rack = t > 0.5 && t < 0.85 ? Math.sin(((t - 0.5) / 0.35) * Math.PI) : 0;
    const wob = this.slot === 2 && this.equipT > 0 ? Math.sin(t * Math.PI * 4) * (1 - t) * 0.25 : 0;
    this.knife.vm.rotation.set(0, 0, wob);
    const ins = Math.sin((1 - this.inspectT / 2.2) * Math.PI) * +(this.inspectT > 0);
    const r = this.slot === 2 ? 0 : rack;
    this.holder.position.set(-ins * 0.12 - r * 0.04, -rise * 0.35 + ins * 0.04 + r * 0.03, r * 0.07);
    this.holder.rotation.set(rise * 0.6 + r * 0.15, ins * 0.9 + r * 0.2, ins * 0.5 + r * 0.55);
    return shots;
  }

  private show() {
    this.guns.forEach((g, i) => (g.vm.visible = i === this.slot));
    this.knife.vm.visible = this.slot === 2;
  }
}
