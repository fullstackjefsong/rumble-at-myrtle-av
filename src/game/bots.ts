import * as THREE from 'three';
import { CENTER_OFFSET, type Character, type Physics } from '../engine/physics';
import type { Player } from '../engine/player';
import type { Fx } from '../engine/fx';
import type { Hittable } from '../engine/weapons';
import { buildFighter, thugLook, type Fighter } from './thug';
import { sfx } from '../engine/audio';
import type { Arena } from './arena';
import type { Theme } from './themes';

export type Difficulty = 'easy' | 'normal' | 'hard';
/** aggro pushes and hunts the player; hider holds cover and peeks; normal patrols. */
type Style = 'aggro' | 'hider' | 'normal';
const STYLES: Style[] = ['aggro', 'hider', 'normal'];

// hit = per-shot hit chance at close range; head = fraction of hits that are headshots.
const DIFFICULTY: Record<Difficulty, { reaction: number; hit: number; head: number; burst: number }> = {
  easy: { reaction: 0.7, hit: 0.12, head: 0.05, burst: 2 },
  normal: { reaction: 0.45, hit: 0.2, head: 0.1, burst: 3 },
  hard: { reaction: 0.28, hit: 0.3, head: 0.18, burst: 4 },
};

const BOT_HP = 150;
const PATROL_SPEED = 4.2;
const STRAFE_SPEED = 5.5;
const ACCEL = 10;
const VIEW_RANGE = 55;
const FOV_COS = Math.cos((65 * Math.PI) / 180);

export const BOT_NAMES = ['Dre', 'Vinnie', 'Hector', 'Ray-Ray', 'Paulie', 'Rico', 'Marcus', 'Big Lou', 'Tito', 'Junior', 'Sal', 'Manny', 'Lamar', 'Nicky', 'Benny', 'Joey Knuckles', 'Smalls', 'Frankie', 'Mookie', 'Izzy', 'Dante', 'Sully', 'Jay-Bird', 'Tommy Two-Tone'];

export const GIRL_NAMES = ['Keisha', 'Roxy', 'Lourdes', 'Tina', 'Shanice', 'Gina', 'Yolanda', 'Dee-Dee', 'Marisol', 'Tanya'];

// Written in plain spoken English so the neural voices pronounce them naturally.
const TAUNTS = {
  harass: ['Yo, nice pajamas, man!', 'Kung Fu Theater called. They want their costume back!', 'Hey, Mister Jumpsuit. You lost or what?', 'Give me that wallet, karate boy!', 'This is not a movie, pal!', 'Your mama dresses you funny!', 'Wax on, wax off, sucker!', 'Forget about it, buddy!', 'What, you gonna kick me? Ha ha!', 'Nice moves. I seen better at Coney Island!'],
  snatch: ['Mine now!', 'Thanks for the donation, sucker!', 'Your lunch money is mine!', 'Too slow! Way too slow!', 'Catch me if you can!', 'Gotcha! Ha ha!'],
  attack: ['You picked the wrong station, chump!', 'We run Myrtle Avenue!', 'Get him, boys!', 'No stunt doubles here, pal!', 'Lights out, karate man!', 'Jump him!'],
};
/** The Myrtle Queens: the female half of the crew. */
const GIRL_TAUNTS: typeof TAUNTS = {
  harass: ['Ooh, look at Mister Yellow Pajamas!', 'Boy, who dressed you? Your grandma?', 'Hey, movie star! The film set is that way!', 'You call that a karate pose? Please.', 'Nice jumpsuit. Very banana.', 'Talk to the hand, karate boy!', 'Whatever, loser!', 'Don\'t even look at me, honey.'],
  snatch: ['Thanks, sweetie!', 'Mine now, honey!', 'Easy money!', 'Too slow, karate boy!', 'Ha! You didn\'t even feel it, did you?'],
  attack: ['Get him, girls!', 'Nobody messes with the Myrtle Queens!', 'You are going down, jumpsuit!', 'Ladies, let\'s go!', 'Oh, you wanna fight me? Bring it!'],
};
export type Taunt = keyof typeof TAUNTS;
/** Flat line order = baked clip index (public/voice/<v>/<i>.mp3); regenerate clips if the taunts change. */
export const TAUNT_LINES: string[] = [...Object.values(TAUNTS).flat(), ...Object.values(GIRL_TAUNTS).flat()];
/** Two of every five thugs are women. */
export const isFemale = (id: number) => id % 5 === 1 || id % 5 === 3;
const femalesBelow = (id: number) => Math.floor(id / 5) * 2 + (id % 5 > 1 ? 1 : 0) + (id % 5 > 3 ? 1 : 0);
/** Baked voice folder: 0–4 male, 5–7 female; consecutive thugs of the same sex get different voices. */
const voiceOf = (id: number) => (isFemale(id) ? 5 + (femalesBelow(id) % 3) : (id - femalesBelow(id)) % 5);
export type BotEvent = { id: number; kind: 'snatch' | 'taunt'; line: string; amount?: number };

/** Valorant "enemy highlight" options: [body, legs]. */
export const ENEMY_COLORS: Record<string, [number, number]> = {
  red: [0xff4655, 0xa8323e],
  yellow: [0xffe23d, 0xb3a020],
  purple: [0xc04dff, 0x7d2fa8],
};

export interface BotHit {
  id: number;
  damage: number;
  head: boolean;
}

class Bot {
  readonly group = new THREE.Group();
  readonly hitboxes: THREE.Mesh[] = [];
  readonly vel = new THREE.Vector3();
  readonly pos = new THREE.Vector3();
  health = BOT_HP;
  yaw = Math.random() * Math.PI * 2;
  waypoint = new THREE.Vector3();
  engaged = false;
  seeTime = 0;
  lostTime = 0;
  alerted = 0;
  canSee = false;
  losTimer = Math.random() * 0.1;
  shotTimer = 0;
  burstLeft = 0;
  strafeTimer = 0;
  strafeDir = 1;
  stuckTimer = 0;
  stuckFrom = new THREE.Vector3();
  stepDist = 0;
  flash = 0;
  kills = 0;
  deaths = 0;
  readonly style: Style;
  cover: THREE.Vector3 | null = null;
  coverTimer = Math.random();
  holdT = 0;
  peek = 0;
  huntT = 0;
  readonly name: string;
  readonly female: boolean;
  readonly voice: number;
  readonly lastSeen = new THREE.Vector3();
  /** Peaceful mode: time until the next pickpocket run, time left fleeing, stolen cash carried. */
  snatchCd = 6 + Math.random() * 8;
  fleeT = 0;
  loot = 0;
  tauntCd = 2 + Math.random() * 6;
  walk = 0;
  private readonly capy: Fighter;

  constructor(readonly id: number, readonly ch: Character, scene: THREE.Scene, color: [number, number], theme: Theme | null) {
    this.female = isFemale(id);
    this.voice = voiceOf(id);
    this.name = this.female ? GIRL_NAMES[femalesBelow(id) % GIRL_NAMES.length] : BOT_NAMES[(id - femalesBelow(id)) % BOT_NAMES.length];
    this.style = STYLES[id % STYLES.length];
    this.capy = buildFighter(thugLook(id, this.female));
    for (const [m, part] of this.capy.parts) {
      m.userData = { hitPart: part, ownerId: id } satisfies Hittable;
      this.hitboxes.push(m);
    }
    this.group.add(this.capy.group);
    this.group.scale.setScalar(1.05);
    this.setColor(color);
    this.setTheme(theme);
    scene.add(this.group);
  }

  /** Themes texture the jacket and pants; the enemy highlight colour stays on headwear and sneakers. */
  setTheme(t: Theme | null) {
    for (const [m, map] of [[this.capy.jacket, t?.body], [this.capy.pants, t?.legs]] as const) {
      m.map = map ?? null;
      m.needsUpdate = true;
    }
  }

  pose(speed: number, dt: number) {
    this.walk += speed * dt * 2.2;
    const a = Math.sin(this.walk) * 0.7 * Math.min(1, speed / 4);
    this.capy.legs[0].rotation.x = a;
    this.capy.legs[1].rotation.x = -a;
    this.capy.arms[0].rotation.x = -a * 0.8;
    this.capy.arms[1].rotation.x = this.shotT > 0 ? -1.6 : a * 0.8;
    this.shotT -= dt;
  }
  shotT = 0;

  setFlash(on: boolean) {
    for (const m of this.capy.flash) m.emissive.setHex(on ? 0x666666 : 0);
  }

  setColor(c: [number, number]) {
    (this.capy.scarf.material as THREE.MeshLambertMaterial).color.setHex(c[0]);
    (this.capy.pack.material as THREE.MeshLambertMaterial).color.setHex(c[1]);
  }
}

export class Bots {
  readonly list: Bot[] = [];
  difficulty: Difficulty = 'normal';
  passive = false;
  /** Peaceful mode: bots never shoot; they break line of sight or run from the player. */
  timid = false;
  color: [number, number] = ENEMY_COLORS.red;
  private theme: Theme | null = null;
  private readonly tmp = new THREE.Vector3();
  /** Snatches and trash talk since the last update (consumed by main). */
  readonly events: BotEvent[] = [];

  private taunt(b: Bot, kind: Taunt, force = false) {
    if (!force && b.tauntCd > 0) return;
    b.tauntCd = 5 + Math.random() * 7;
    const lines = (b.female ? GIRL_TAUNTS : TAUNTS)[kind];
    this.events.push({ id: b.id, kind: 'taunt', line: lines[(Math.random() * lines.length) | 0] });
  }

  constructor(private scene: THREE.Scene, private physics: Physics, private arena: Arena, private fx: Fx) {}

  get hitboxes() {
    return this.list.flatMap((b) => b.hitboxes);
  }

  setTheme(t: Theme | null) {
    this.theme = t;
    for (const b of this.list) b.setTheme(t);
  }

  setColor(name: string) {
    this.color = ENEMY_COLORS[name] ?? ENEMY_COLORS.red;
    for (const b of this.list) b.setColor(this.color);
  }

  setCount(n: number, playerPos: THREE.Vector3) {
    for (const b of this.list) {
      this.scene.remove(b.group);
      this.physics.world.removeCharacterController(b.ch.controller);
      this.physics.world.removeRigidBody(b.ch.body);
    }
    this.list.length = 0;
    for (let i = 0; i < n; i++) {
      const p = this.arena.botSpawn(i, playerPos);
      const b = new Bot(i, this.physics.createCharacter(p.x, 0.05, p.z), this.scene, this.color, this.theme);
      this.place(b, p);
      this.list.push(b);
    }
  }

  respawn(b: Bot, playerPos: THREE.Vector3) {
    this.place(b, this.arena.botSpawn((Math.random() * 1e4) | 0, playerPos));
  }

  private place(b: Bot, p: THREE.Vector3) {
    this.physics.teleport(b.ch, p.x, 0.05, p.z);
    b.pos.set(p.x, 0, p.z);
    b.health = BOT_HP;
    b.engaged = b.canSee = false;
    b.seeTime = b.lostTime = b.alerted = 0;
    b.vel.set(0, 0, 0);
    b.cover = null;
    b.peek = b.holdT = b.huntT = b.fleeT = b.loot = 0;
    b.snatchCd = 6 + Math.random() * 8;
    b.yaw = Math.random() * Math.PI * 2;
    b.waypoint.copy(this.arena.randomWaypoint());
  }

  /** Alert unaware bots within r metres and send them to investigate. */
  noise(p: THREE.Vector3, r: number) {
    for (const b of this.list) {
      if (b.engaged || b.pos.distanceToSquared(p) > r * r) continue;
      b.alerted = Math.max(b.alerted, 1.2);
      b.waypoint.set(p.x, 0, p.z);
    }
  }

  /** True if the bot is unaware or the attacker is behind it. */
  backstab(id: number, from: THREE.Vector3) {
    const b = this.list[id];
    if (!b) return false;
    const fx = -Math.sin(b.yaw);
    const fz = -Math.cos(b.yaw);
    return !b.engaged || fx * (from.x - b.pos.x) + fz * (from.z - b.pos.z) < 0;
  }

  resetAll(playerPos: THREE.Vector3) {
    for (const b of this.list) this.respawn(b, playerPos);
  }

  /** Apply player damage; returns whether the bot died (and instantly respawns it). */
  damage(id: number, amount: number, playerPos: THREE.Vector3) {
    const b = this.list[id];
    if (!b) return false;
    b.health -= amount;
    b.flash = 0.08;
    b.alerted = 2;
    // Peaceful thugs bolt when hit and give up the current pickpocket run.
    if (this.timid) {
      b.fleeT = Math.max(b.fleeT, 4);
      b.snatchCd = Math.max(b.snatchCd, 6);
    }
    if (b.health > 0) return false;
    b.deaths++;
    this.respawn(b, playerPos);
    return true;
  }

  resetStats() {
    for (const b of this.list) b.kills = b.deaths = 0;
  }

  update(dt: number, player: Player, camera: THREE.Camera): BotHit[] {
    const cfg = DIFFICULTY[this.difficulty];
    const hits: BotHit[] = [];
    const pFeet = player.feet;
    const pEye = pFeet.clone().setY(pFeet.y + player.eyeHeight);

    for (const b of this.list) {
      const t = b.ch.body.translation();
      b.pos.set(t.x, t.y - CENTER_OFFSET, t.z);
      const eye = this.tmp.set(b.pos.x, b.pos.y + 1.6, b.pos.z);
      const toP = pEye.clone().sub(eye);
      const dist = toP.length();
      toP.divideScalar(dist || 1);
      b.alerted -= dt;
      b.flash -= dt;
      b.tauntCd -= dt;
      b.setFlash(b.flash > 0);

      b.losTimer -= dt;
      if (b.losTimer <= 0) {
        b.losTimer = 0.1;
        const facing = -Math.sin(b.yaw) * toP.x - Math.cos(b.yaw) * toP.z;
        const inView = dist < 1.5 || b.alerted > 0 || b.engaged || facing > FOV_COS;
        b.canSee = false;
        if (!this.passive && player.alive && dist < VIEW_RANGE && inView) {
          const hit = this.physics.castRay(eye, toP, dist + 1, b.ch.body);
          b.canSee = !!hit && hit.collider.handle === player.ch.collider.handle;
        }
      }

      const desired = new THREE.Vector3();
      let faceYaw: number | null = null;
      if (b.canSee && !this.timid) {
        if (!b.engaged) this.taunt(b, 'attack');
        b.engaged = true;
        b.seeTime += dt;
        b.lostTime = 0;
        b.lastSeen.copy(pFeet);
        faceYaw = Math.atan2(-toP.x, -toP.z);
      } else if (b.engaged) {
        b.seeTime = 0;
        b.lostTime += dt;
        if (b.lostTime > (b.style === 'aggro' ? 0.4 : 2.5)) {
          b.engaged = false;
          b.waypoint.copy(b.lastSeen);
        }
      }

      if (b.engaged && b.canSee) {
        b.shotTimer -= dt;
        b.strafeTimer -= dt;
        const ready = b.seeTime >= cfg.reaction * (b.style === 'aggro' ? 0.8 : 1) && player.protect <= 0;
        if (ready && b.strafeTimer <= 0) {
          // Plant feet (counter-strafe) then fire once nearly stopped.
          if (Math.hypot(b.vel.x, b.vel.z) < 1.2 && b.shotTimer <= 0) {
            if (b.burstLeft <= 0) b.burstLeft = cfg.burst - 1 + ((Math.random() * 2) | 0);
            this.shoot(b, player, pEye, dist, cfg, hits, camera);
            b.burstLeft--;
            if (b.burstLeft > 0) b.shotTimer = 0.11;
            else {
              b.shotTimer = 0.45 + Math.random() * 0.5;
              // Hiders duck back into cover between bursts.
              b.strafeTimer = b.style === 'hider' && b.cover ? 0.9 + Math.random() * 0.6 : 0.25 + Math.random() * 0.35;
              b.strafeDir = Math.random() < 0.5 ? -1 : 1;
            }
          }
        } else if (b.style === 'hider' && b.cover) {
          desired.set(b.cover.x - b.pos.x, 0, b.cover.z - b.pos.z);
          if (desired.lengthSq() > 0.1) desired.normalize().multiplyScalar(STRAFE_SPEED);
          else desired.set(0, 0, 0);
        } else {
          desired.set(-toP.z * b.strafeDir, 0, toP.x * b.strafeDir).normalize().multiplyScalar(STRAFE_SPEED);
          // Aggressors close the distance while strafing.
          if (b.style === 'aggro' && dist > 5) desired.add(new THREE.Vector3(toP.x, 0, toP.z).normalize().multiplyScalar(3.5));
        }
      } else if (this.timid && player.alive && b.fleeT <= 0 && b.style !== 'hider' && (b.snatchCd -= dt) <= 0 && dist < 35) {
        // Pickpocket run: rush the player, lift some cash, then bolt.
        const fd = Math.hypot(pFeet.x - b.pos.x, pFeet.z - b.pos.z);
        if (fd < 1.6) {
          const amount = 5 + ((Math.random() * 16) | 0);
          b.loot += amount;
          b.fleeT = 6;
          b.snatchCd = 10 + Math.random() * 10;
          b.tauntCd = 0;
          const lines = (b.female ? GIRL_TAUNTS : TAUNTS).snatch;
          this.events.push({ id: b.id, kind: 'snatch', amount, line: lines[(Math.random() * lines.length) | 0] });
        } else {
          if (fd < 14) this.taunt(b, 'harass');
          desired.set(pFeet.x - b.pos.x, 0, pFeet.z - b.pos.z).normalize().multiplyScalar(STRAFE_SPEED * 1.1);
          this.avoid(b, desired);
          this.stuckCheck(b, dt, desired);
          faceYaw = Math.atan2(-desired.x, -desired.z);
        }
      } else if (this.timid && (b.fleeT > 0 || b.canSee || b.alerted > 0 || dist < 12)) {
        b.fleeT -= dt;
        if (dist < 10 && b.loot === 0) this.taunt(b, 'harass');
        // Threatened in peaceful mode: duck behind cover, otherwise sprint away with a sideways juke.
        if (!this.hide(b, dt, pEye, player, desired)) {
          desired.set(-toP.x - toP.z * b.strafeDir * 0.5, 0, -toP.z + toP.x * b.strafeDir * 0.5).normalize().multiplyScalar(STRAFE_SPEED);
          this.avoid(b, desired);
          this.stuckCheck(b, dt, desired);
        }
        if (desired.lengthSq() > 0.1) faceYaw = Math.atan2(-desired.x, -desired.z);
      } else if (b.style === 'hider' && !this.passive && !this.timid && this.hide(b, dt, pEye, player, desired)) {
        faceYaw = b.peek > 0 || desired.lengthSq() < 0.1 ? Math.atan2(-toP.x, -toP.z) : Math.atan2(-desired.x, -desired.z);
      } else {
        // Patrol or move to last known position.
        const target = b.waypoint;
        if (b.style === 'aggro' && !this.passive && !this.timid && (b.huntT -= dt) <= 0) {
          // Hunters home in on the player's rough position.
          b.huntT = 3 + Math.random() * 2;
          target.set(pFeet.x + (Math.random() - 0.5) * 10, 0, pFeet.z + (Math.random() - 0.5) * 10);
        }
        const d = new THREE.Vector3(target.x - b.pos.x, 0, target.z - b.pos.z);
        if (d.length() < 1.5) b.waypoint.copy(this.arena.randomWaypoint());
        desired.copy(d.normalize().multiplyScalar(b.style === 'aggro' && !this.passive && !this.timid ? STRAFE_SPEED : PATROL_SPEED));
        if (this.passive) {
          // Range mode: ADAD-style jukes so targets aren't static.
          b.strafeTimer -= dt;
          if (b.strafeTimer <= 0) {
            b.strafeTimer = 0.4 + Math.random() * 0.9;
            b.strafeDir = Math.random() < 0.3 ? 0 : Math.random() < 0.5 ? -1 : 1;
          }
          desired.multiplyScalar(b.strafeDir === 0 ? 0 : 1);
        }
        this.avoid(b, desired);
        this.stuckCheck(b, dt, desired);
        if (desired.lengthSq() > 0.1) faceYaw = Math.atan2(-desired.x, -desired.z);
      }
      this.separate(b, desired);

      b.vel.lerp(desired, Math.min(1, ACCEL * dt));
      if (faceYaw !== null) {
        let dy = faceYaw - b.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        b.yaw += dy * Math.min(1, dt * 10);
      }
      this.physics.move(b.ch, b.vel.x * dt, -2 * dt, b.vel.z * dt);

      const speed = Math.hypot(b.vel.x, b.vel.z);
      b.pose(speed, dt);
      const pd = b.pos.distanceTo(pFeet);
      if (speed > 4 && pd < 25) {
        b.stepDist += speed * dt;
        if (b.stepDist > 2.4) {
          b.stepDist = 0;
          sfx.step(this.pan(b.pos, camera), 0.35 * (1 - pd / 25));
        }
      }
    }
    return hits;
  }

  /** Copy resolved physics positions to meshes (call after physics.step). */
  sync() {
    for (const b of this.list) {
      const t = b.ch.body.translation();
      b.group.position.set(t.x, t.y - CENTER_OFFSET, t.z);
      b.group.rotation.y = b.yaw;
    }
  }

  private shoot(b: Bot, player: Player, pEye: THREE.Vector3, dist: number, cfg: (typeof DIFFICULTY)[Difficulty], hits: BotHit[], camera: THREE.Camera) {
    let chance = cfg.hit * Math.max(0.25, 1.25 - dist / 45);
    if (player.horizontalSpeed > 3) chance *= 0.55;
    if (!player.grounded) chance *= 0.5;
    const muzzle = new THREE.Vector3(b.pos.x - Math.sin(b.yaw) * 0.5, b.pos.y + 1.6, b.pos.z - Math.cos(b.yaw) * 0.5);
    b.shotT = 0.25;
    const target = pEye.clone().setY(pEye.y - 0.4);
    if (Math.random() < chance) {
      const head = Math.random() < cfg.head;
      hits.push({ id: b.id, damage: head ? 150 : 40, head });
    } else {
      target.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(2.2));
      if (dist > 4 && Math.random() < 0.5) sfx.whiz(this.pan(b.pos, camera));
    }
    this.fx.projectile(muzzle, target, 'bottle');
    sfx.botShot(this.pan(b.pos, camera), dist);
  }

  /** Hider behaviour when the player isn't visible: hold a covered spot, peek occasionally. Returns false if no cover. */
  private hide(b: Bot, dt: number, pEye: THREE.Vector3, player: Player, desired: THREE.Vector3) {
    b.coverTimer -= dt;
    if (b.coverTimer <= 0) {
      b.coverTimer = 1 + Math.random() * 0.5;
      // Relocate if the spot is exposed, or now and then so campers don't sit forever.
      if (!b.cover || b.holdT > 10 || !this.hiddenFrom(b.cover, pEye, player)) {
        b.cover = this.findCover(b, pEye, player);
        b.holdT = 0;
      }
    }
    if (!b.cover) return false;
    if (b.peek > 0) {
      b.peek -= dt;
      desired.set(b.lastSeen.x - b.pos.x, 0, b.lastSeen.z - b.pos.z).normalize().multiplyScalar(STRAFE_SPEED * 0.8);
      return true;
    }
    desired.set(b.cover.x - b.pos.x, 0, b.cover.z - b.pos.z);
    const len = desired.length();
    if (len < 0.4) {
      desired.set(0, 0, 0);
      b.holdT += dt;
      if (!this.timid && (b.engaged || b.alerted > 0) && b.holdT > 2 && Math.random() < dt * 0.6) {
        b.peek = 0.6 + Math.random() * 0.4;
        b.holdT = 0;
      }
    } else {
      desired.multiplyScalar((len < 2 ? PATROL_SPEED * 0.6 : STRAFE_SPEED) / len);
      this.avoid(b, desired);
    }
    return true;
  }

  private findCover(b: Bot, pEye: THREE.Vector3, player: Player) {
    let best: THREE.Vector3 | null = null;
    let bestScore = Infinity;
    for (const c of this.arena.cover) {
      const score = c.distanceTo(b.pos) + Math.random() * 6;
      if (score > 26 || score >= bestScore || c.distanceTo(pEye) < 6) continue;
      if (this.list.some((o) => o !== b && o.cover === c)) continue;
      if (!this.hiddenFrom(c, pEye, player)) continue;
      best = c;
      bestScore = score;
    }
    return best;
  }

  private hiddenFrom(c: THREE.Vector3, pEye: THREE.Vector3, player: Player) {
    const d = new THREE.Vector3(c.x - pEye.x, 1.3 - pEye.y, c.z - pEye.z);
    const len = d.length();
    const hit = this.physics.castRay(pEye, d.divideScalar(len), len, player.ch.body);
    return !!hit && hit.dist < len - 0.6;
  }

  private pan(p: THREE.Vector3, camera: THREE.Camera) {
    const local = p.clone().setY(camera.position.y);
    camera.worldToLocal(local);
    return local.x / (Math.hypot(local.x, local.z) || 1);
  }

  private avoid(b: Bot, desired: THREE.Vector3) {
    if (desired.lengthSq() < 0.01) return;
    const dir = desired.clone().normalize();
    const o = { x: b.pos.x, y: b.pos.y + 1.0, z: b.pos.z };
    const feel = (angle: number) => {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const d = { x: dir.x * c - dir.z * s, y: 0, z: dir.x * s + dir.z * c };
      return this.physics.castRay(o, d, 2.4, b.ch.body)?.dist ?? 2.4;
    };
    const front = feel(0);
    const left = feel(-0.6);
    const right = feel(0.6);
    if (front < 2.4 || left < 1.4 || right < 1.4) {
      const turn = left > right ? -1.2 : 1.2;
      const k = front < 2.4 ? 1 : 0.4;
      desired.applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn * k);
    }
  }

  private separate(b: Bot, desired: THREE.Vector3) {
    for (const o of this.list) {
      if (o === b) continue;
      const dx = b.pos.x - o.pos.x;
      const dz = b.pos.z - o.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 3.2 && d2 > 1e-4) {
        const f = (1.8 - Math.sqrt(d2)) * 3;
        desired.x += (dx / Math.sqrt(d2)) * f;
        desired.z += (dz / Math.sqrt(d2)) * f;
      }
    }
  }

  private stuckCheck(b: Bot, dt: number, desired: THREE.Vector3) {
    b.stuckTimer += dt;
    if (b.stuckTimer < 1.5) return;
    if (desired.lengthSq() > 1 && b.pos.distanceTo(b.stuckFrom) < 0.6) b.waypoint.copy(this.arena.randomWaypoint());
    b.stuckTimer = 0;
    b.stuckFrom.copy(b.pos);
  }
}
