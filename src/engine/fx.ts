import * as THREE from 'three';

interface Fading {
  obj: THREE.Mesh | THREE.Line;
  life: number;
  max: number;
}

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const CHI = new THREE.MeshBasicMaterial({ color: 0xffd23f });
const CRACKER = lambert(0xd7141a);
const GOLD = lambert(0xffc83d);
/** Malt-liquor brown and green glass. */
const BOTTLES = [0x5a3412, 0x2f6b2a].map((c) => new THREE.MeshLambertMaterial({ color: c, emissive: 0x111111 }));
export type ProjectileKind = 'chi' | 'firecracker' | 'bottle' | 'chuck';
const STICK = lambert(0x1a1a1a);
/** Thrown nunchucks fly out at this speed (m/s) and come back just as fast. */
const CHUCK_SPEED = 38;
/** Short-lived tracers, impact marks, flying ammo and puffs. */
export class Fx {
  private items: Fading[] = [];
  private impactGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  private ball = new THREE.SphereGeometry(1, 12, 8);
  private box = new THREE.BoxGeometry(1, 1, 1);
  private flying: { obj: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; arc: number; home?: () => THREE.Vector3 }[] = [];

  tracers = true;

  constructor(private scene: THREE.Scene) {}

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xfff2a8, life = 0.07) {
    if (!this.tracers) return;
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true });
    this.add(new THREE.Line(geo, mat), life);
  }

  impact(point: THREE.Vector3, color = 0x222222, life = 1.5) {
    const mesh = new THREE.Mesh(this.impactGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
    mesh.position.copy(point);
    this.add(mesh, life);
  }

  /**
   * Visual-only flying ammo; returns the outbound flight time in seconds. Firecrackers and bottles lob and tumble;
   * nunchucks spin flat like a boomerang and, given `home`, fly back to it.
   */
  projectile(from: THREE.Vector3, to: THREE.Vector3, kind: ProjectileKind, home?: () => THREE.Vector3) {
    const lob = kind === 'firecracker' || kind === 'bottle';
    let obj: THREE.Mesh;
    if (kind === 'chuck') {
      // Child offsets are in the stick's scaled local space: x × 0.04 m, z × 0.3 m.
      obj = new THREE.Mesh(this.box, STICK);
      obj.scale.set(0.04, 0.04, 0.3);
      const other = new THREE.Mesh(this.box, STICK);
      other.position.set(3, 0, 0.6);
      obj.add(other);
      for (const [x, z] of [[0, -0.45], [3, 1.05]]) {
        const band = new THREE.Mesh(this.box, GOLD);
        band.position.set(x, 0, z);
        band.scale.set(1.15, 1.15, 0.08);
        obj.add(band);
      }
    } else if (kind === 'chi') {
      obj = new THREE.Mesh(this.ball, CHI);
      obj.scale.set(0.05, 0.05, 0.12);
    } else if (kind === 'firecracker') {
      obj = new THREE.Mesh(this.box, CRACKER);
      obj.scale.set(0.12, 0.3, 0.12);
      const band = new THREE.Mesh(this.box, GOLD);
      band.scale.set(1.05, 0.15, 1.05);
      obj.add(band);
    } else {
      obj = new THREE.Mesh(this.box, BOTTLES[(Math.random() * 2) | 0]);
      obj.scale.set(0.08, 0.26, 0.08);
    }
    const dur = kind === 'chuck' ? Math.max(0.08, from.distanceTo(to) / CHUCK_SPEED) : Math.min(lob ? 1.2 : 0.35, from.distanceTo(to) / (lob ? 34 : 120));
    obj.lookAt(to);
    obj.position.copy(from);
    this.scene.add(obj);
    this.flying.push({ obj, from: from.clone(), to: to.clone(), t: 0, dur, arc: lob ? from.distanceTo(to) * 0.08 : 0, home });
    return dur;
  }
  /** Expanding, fading puff (firecracker blast, KO dust). */
  boom(point: THREE.Vector3, radius: number, color: number, chunks = 8) {
    const mesh = new THREE.Mesh(this.ball, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    mesh.position.copy(point);
    mesh.userData.grow = radius;
    this.add(mesh, 0.35);
    for (let i = 0; i < chunks; i++) {
      const p = point.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(radius));
      this.impact(p, color, 0.6 + Math.random() * 0.6);
    }
  }

  private add(obj: THREE.Mesh | THREE.Line, life: number) {
    this.scene.add(obj);
    this.items.push({ obj, life, max: life });
  }

  update(dt: number) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      if (f.home) {
        // Boomerang: out to the target, then curve back to the (moving) hand while spinning flat.
        const back = Math.min(1, Math.max(0, f.t / f.dur - 1));
        if (back > 0) f.obj.position.lerpVectors(f.to, f.home(), back).y += Math.sin(back * Math.PI) * 0.4;
        else f.obj.position.lerpVectors(f.from, f.to, u);
        f.obj.rotation.y += dt * 28;
        if (back >= 1) {
          this.scene.remove(f.obj);
          this.flying.splice(i, 1);
        }
        continue;
      }
      f.obj.position.lerpVectors(f.from, f.to, u).y += f.arc * 4 * u * (1 - u);
      if (f.arc) f.obj.rotation.x += dt * 9;
      if (u >= 1) {
        this.scene.remove(f.obj);
        this.flying.splice(i, 1);
      }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      const mat = it.obj.material as THREE.Material;
      mat.opacity = Math.max(0, it.life / it.max) * (it.obj.userData.grow ? 0.45 : 1);
      if (it.obj.userData.grow) it.obj.scale.setScalar(it.obj.userData.grow * (0.3 + 0.7 * (1 - it.life / it.max)));
      if (it.life <= 0) {
        this.scene.remove(it.obj);
        if (it.obj instanceof THREE.Line) it.obj.geometry.dispose();
        mat.dispose();
        this.items.splice(i, 1);
      }
    }
  }
}
