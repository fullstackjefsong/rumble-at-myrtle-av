/** Tiny synthesized SFX — no audio files, ~0 bytes of assets. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.6;

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    this.master.gain.value = this.volume;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private out(pan = 0, vol = 1): AudioNode | null {
    if (!this.ctx) return null;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (pan !== 0) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(this.master);
    } else g.connect(this.master);
    return g;
  }

  private burst(dest: AudioNode, t: number, dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'bandpass', freqEnd?: number) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5, dur + 0.02);
  }

  private tone(dest: AudioNode, t: number, dur: number, f0: number, f1: number, vol: number, type: OscillatorType = 'sine') {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private play(vol: number, fn: (d: AudioNode, t: number) => void, pan = 0) {
    const d = this.out(pan, vol);
    if (d) fn(d, this.ctx!.currentTime);
  }

  /** Nunchuck strike: whip whoosh + wooden clack; the opening strike of a combo may get a battle cry. */
  chuck(first = false) {
    this.play(0.8, (d, t) => {
      this.burst(d, t, 0.09, 700, 1.5, 0.7, 'bandpass', 3200);
      this.tone(d, t + 0.05, 0.035, 1500, 900, 0.6, 'triangle');
      this.burst(d, t + 0.05, 0.03, 2600, 6, 0.8);
    });
    if (first && Math.random() < 0.5) this.kiai(false);
  }

  /** Thrown nunchucks: whirring whooshes out and back, then a wooden clack as they're caught. */
  whirl(out: number) {
    this.play(0.5, (d, t) => {
      for (let at = 0; at < out * 2; at += 0.07) this.burst(d, t + at, 0.06, 900 + 700 * Math.sin((at / (out * 2)) * Math.PI), 2, 0.6, 'bandpass', 2400);
      this.tone(d, t + out * 2, 0.04, 1400, 800, 0.5, 'triangle');
      this.burst(d, t + out * 2, 0.03, 2400, 6, 0.8);
    });
  }

  /** Firecracker toss: fuse hiss and a short shout. */
  toss() {
    this.play(0.6, (d, t) => {
      this.burst(d, t, 0.5, 6000, 0.7, 0.35, 'highpass');
      this.burst(d, t, 0.12, 500, 1.2, 0.6, 'bandpass', 1800);
    });
    this.kiai(false);
  }

  /** String of firecrackers going off. */
  crackle() {
    this.play(0.9, (d, t) => {
      this.burst(d, t, 0.35, 700, 0.6, 1, 'lowpass', 120);
      this.tone(d, t, 0.25, 110, 40, 0.8);
      for (let i = 0; i < 16; i++) {
        const at = t + 0.04 + Math.random() * 0.75;
        this.burst(d, at, 0.035, 1400 + Math.random() * 2600, 1.2, 0.5 + Math.random() * 0.5);
        this.tone(d, at, 0.03, 900 + Math.random() * 600, 300, 0.25, 'square');
      }
    });
  }

  /** Hong Kong cinema battle cry: heavy = "Wa-taaah!", light = a sharp "Hwa!". */
  kiai(heavy: boolean) {
    const k = 0.92 + Math.random() * 0.16;
    this.play(heavy ? 0.55 : 0.4, (d, t) => {
      if (heavy) {
        this.voice(d, t, 0.13, [560 * k, 640 * k, 600 * k], [[300, 820]], [[700, 1250]], 0.7);
        this.burst(d, t + 0.15, 0.025, 4000, 2, 0.5);
        this.voice(d, t + 0.17, 0.6, [700 * k, 880 * k, 560 * k], [[850, 800]], [[1250, 1150]], 0.9, 7);
      } else this.voice(d, t, 0.17, [620 * k, 760 * k, 520 * k], [[500, 850]], [[1500, 1250]], 0.8);
    });
  }

  /** Thug KO: "Oof—argh" grunt plus a body thud. */
  thug(k = 1) {
    this.play(0.75, (d, t) => {
      this.voice(d, t, 0.12, [200 * k, 210 * k, 150 * k], [[380, 420]], [[850, 900]], 0.8);
      this.voice(d, t + 0.14, 0.38, [190 * k, 170 * k, 80 * k], [[650, 700]], [[1100, 1000]], 0.8, 9);
      this.tone(d, t + 0.3, 0.2, 90, 40, 0.8);
      this.burst(d, t + 0.3, 0.15, 400, 1, 0.6, 'lowpass');
    });
  }

  /** Pocket picked: "yoink" whoosh and jingling coins. */
  snatch() {
    this.play(0.5, (d, t) => {
      this.burst(d, t, 0.15, 3000, 1.5, 0.6, 'bandpass', 700);
      [2600, 3300, 2900].forEach((f, i) => this.tone(d, t + 0.05 + i * 0.06, 0.12, f, f * 0.98, 0.35, 'triangle'));
    });
  }

  /** Cash recovered from a KO'd pickpocket. */
  cash() {
    this.play(0.4, (d, t) => [1800, 2400, 3200].forEach((f, i) => this.tone(d, t + i * 0.07, 0.15, f, f, 0.4, 'triangle')));
  }

  /** Sawtooth "voice" through two formant filters (f1/f2 glide [from, to]). */
  private voice(dest: AudioNode, t: number, dur: number, p: [number, number, number], f1: [number, number][], f2: [number, number][], vol: number, vibrato = 0) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(p[0], t);
    o.frequency.linearRampToValueAtTime(p[1], t + dur * 0.3);
    o.frequency.exponentialRampToValueAtTime(p[2], t + dur);
    if (vibrato) {
      const lfo = c.createOscillator();
      const depth = c.createGain();
      lfo.frequency.value = vibrato;
      depth.gain.value = p[1] * 0.03;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.02);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.setValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    for (const [[a, b], q, gain] of [[f1[0], 6, 1], [f2[0], 9, 0.6]] as const) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q;
      bp.frequency.setValueAtTime(a, t);
      bp.frequency.linearRampToValueAtTime(b, t + Math.min(0.08, dur));
      const fg = c.createGain();
      fg.gain.value = gain * 3;
      o.connect(bp).connect(fg).connect(g);
    }
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Spoken trash talk: pre-baked neural voice clips in public/voice/<voice>/<line>.mp3 (precached, works offline). */
  voiceOn = true;
  private clips = new Map<string, Promise<AudioBuffer | null>>();
  private talkingUntil = 0;
  say(line: number, voice: number) {
    const c = this.ctx;
    if (!this.voiceOn || !c || line < 0 || c.currentTime < this.talkingUntil) return;
    const key = `${voice}/${line}`;
    let clip = this.clips.get(key);
    if (!clip) {
      clip = fetch(`${import.meta.env.BASE_URL}voice/${key}.mp3`)
        .then((r) => r.arrayBuffer())
        .then((b) => c.decodeAudioData(b))
        .catch(() => null);
      this.clips.set(key, clip);
    }
    this.talkingUntil = c.currentTime + 0.5;
    void clip.then((buf) => {
      const d = buf && this.out(0, 1.4);
      if (!d) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(d);
      src.start();
      this.talkingUntil = c.currentTime + buf.duration;
    });
  }
  jump() {
    this.play(0.3, (d, t) => this.burst(d, t, 0.08, 500, 1, 1, 'bandpass', 900));
  }

  /** Punch / one-inch punch whoosh. */
  knife(heavy: boolean) {
    this.play(heavy ? 0.6 : 0.45, (d, t) => this.burst(d, t + (heavy ? 0.12 : 0), heavy ? 0.2 : 0.11, 500, 1.5, 1, 'bandpass', heavy ? 3500 : 2600));
  }

  /** Chain-punch "fwip": a tight, rising air snap, slightly detuned each time. */
  jab() {
    const k = 0.85 + Math.random() * 0.3;
    this.play(0.55, (d, t) => {
      this.burst(d, t, 0.06, 1400 * k, 2.5, 1, 'bandpass', 5200 * k);
      this.burst(d, t + 0.035, 0.015, 3800, 4, 0.5);
    });
  }

  /** The flurry chant: "a-ta-ta-ta-ta" in quick syllables. */
  chant(n: number) {
    const k = 0.95 + Math.random() * 0.1;
    this.play(0.4, (d, t) => {
      for (let i = 0; i < n; i++) {
        const at = t + i * 0.085, p = (700 + i * 15) * k;
        this.burst(d, at, 0.012, 4200, 2, 0.6);
        this.voice(d, at + 0.008, 0.06, [p, p * 1.05, p * 0.95], [[750, 800]], [[1250, 1200]], 0.7);
      }
    });
  }

  /** Classic kung fu movie impact: thump + sharp crack + slap tail. A sneak hit lands a double "pak-pak". */
  knifeHit(back: boolean) {
    this.play(0.8, (d, t) => {
      for (const at of back ? [t, t + 0.09] : [t]) {
        this.tone(d, at, 0.14, 150, 45, 1);
        this.burst(d, at, 0.03, 1300, 0.8, 1);
        this.burst(d, at + 0.005, 0.05, 4200, 0.9, 0.7, 'highpass');
        this.burst(d, at + 0.02, 0.14, 2600, 1.2, 0.45, 'bandpass', 700);
      }
    });
  }

  knifeWall() {
    this.play(0.35, (d, t) => {
      this.tone(d, t, 0.08, 220, 90, 0.7);
      this.burst(d, t, 0.06, 800, 1, 0.8, 'lowpass');
    });
  }

  /** Draw flair: fists get knuckle cracks; nunchucks twirl (whoosh-whoosh) then snap into the armpit. */
  equip(knife: boolean, dur: number) {
    this.play(0.35, (d, t) => {
      if (knife) {
        for (let i = 0; i < 3; i++) this.burst(d, t + 0.08 + i * 0.07, 0.02, 2200 + i * 300, 8, 1);
        this.burst(d, t + dur * 0.6, 0.06, 1200, 2, 0.8, 'bandpass', 3000);
      } else {
        for (let i = 0; i < 3; i++) this.burst(d, t + 0.05 + i * 0.13, 0.1, 600, 1.5, 0.8, 'bandpass', 2800);
        this.tone(d, t + dur * 0.72, 0.04, 1500, 900, 0.5, 'triangle');
        this.burst(d, t + dur * 0.72, 0.03, 2600, 6, 1);
      }
    });
  }
  ads(on: boolean) {
    this.play(0.2, (d, t) => this.burst(d, t, 0.04, on ? 2600 : 1800, 5, 1));
  }

  whiz(pan: number) {
    this.play(0.35, (d, t) => this.burst(d, t, 0.12, 5000, 3, 1, 'bandpass', 1500), pan);
  }

  death() {
    this.play(0.7, (d, t) => {
      this.tone(d, t, 0.8, 300, 40, 0.8, 'sawtooth');
      this.burst(d, t, 0.5, 300, 0.7, 0.6, 'lowpass');
    });
  }

  respawn() {
    this.play(0.3, (d, t) => {
      this.tone(d, t, 0.15, 440, 880, 0.5, 'triangle');
      this.tone(d, t + 0.1, 0.2, 880, 1320, 0.4, 'triangle');
    });
  }

  heartbeat() {
    this.play(0.5, (d, t) => {
      this.tone(d, t, 0.12, 70, 45, 1);
      this.tone(d, t + 0.18, 0.1, 65, 40, 0.7);
    });
  }

  ui(click: boolean) {
    this.play(click ? 0.25 : 0.1, (d, t) => this.tone(d, t, click ? 0.06 : 0.03, click ? 1200 : 1800, click ? 900 : 1700, 0.6, 'triangle'));
  }

  matchStart() {
    this.play(0.35, (d, t) => {
      for (let i = 0; i < 3; i++) this.tone(d, t + i * 0.18, 0.12, i === 2 ? 1320 : 660, i === 2 ? 1320 : 660, 0.6, 'square');
    });
  }

  tick() {
    this.play(0.2, (d, t) => this.tone(d, t, 0.05, 1500, 1500, 0.6, 'square'));
  }

  matchEnd() {
    this.play(0.4, (d, t) => {
      [660, 550, 440, 330].forEach((f, i) => this.tone(d, t + i * 0.15, 0.3, f, f, 0.5, 'triangle'));
    });
  }

  botShot(pan: number, dist: number) {
    const d = this.out(pan, Math.min(0.7, 6 / (6 + dist)));
    if (!d) return;
    const t = this.ctx!.currentTime;
    this.burst(d, t, 0.18, 400, 1.2, 0.8, 'bandpass', 1600 - Math.min(dist * 15, 800));
  }

  hit(head: boolean) {
    const d = this.out(0, 0.5);
    if (!d) return;
    const t = this.ctx!.currentTime;
    if (head) {
      this.tone(d, t, 0.18, 2400, 2300, 0.5);
      this.tone(d, t, 0.12, 3600, 3500, 0.2);
    } else this.tone(d, t, 0.04, 900, 700, 0.35, 'square');
  }

  /** Unused kill ding; KOs use thug(). Kill confirm; pitch climbs with the current streak (capped at 5). */
  kill(head: boolean, streak = 1) {
    const d = this.out(0, 0.45);
    if (!d) return;
    const t = this.ctx!.currentTime + 0.05;
    const k = Math.pow(1.122, Math.min(5, streak) - 1);
    this.tone(d, t, 0.12, 880 * k, 880 * k, 0.5, 'triangle');
    const f = (head ? 1760 : 1320) * k;
    this.tone(d, t + 0.08, 0.22, f, f, 0.5, 'triangle');
  }

  hurt() {
    const d = this.out(0, 0.8);
    if (!d) return;
    const t = this.ctx!.currentTime;
    this.tone(d, t, 0.2, 110, 50, 0.8);
    this.burst(d, t, 0.1, 400, 1, 0.5);
    this.burst(d, t, 0.3, 5000, 0.8, 0.6, 'highpass');
    for (let i = 0; i < 5; i++) this.tone(d, t + Math.random() * 0.2, 0.08, 3000 + Math.random() * 2500, 2800, 0.12, 'triangle');
  }

  step(pan = 0, vol = 0.35) {
    const d = this.out(pan, vol);
    if (!d) return;
    const t = this.ctx!.currentTime;
    this.burst(d, t, 0.06, 300 + Math.random() * 150, 1.2, 1);
    this.burst(d, t + 0.015, 0.04, 2500, 2, 0.25);
  }

  land() {
    const d = this.out(0, 0.5);
    if (!d) return;
    const t = this.ctx!.currentTime;
    this.burst(d, t, 0.12, 200, 1, 1);
  }

  reload(dur = 2.5) {
    const d = this.out(0, 0.35);
    if (!d) return;
    const t = this.ctx!.currentTime;
    const k = dur / 2.5;
    this.burst(d, t + 0.3 * k, 0.05, 1800, 4, 1);
    this.burst(d, t + 1.5 * k, 0.06, 1400, 4, 1);
    this.burst(d, t + 2.1 * k, 0.05, 2600, 5, 1);
    this.burst(d, t + 2.2 * k, 0.06, 1600, 5, 1);
  }

  empty() {
    const d = this.out(0, 0.3);
    if (!d) return;
    this.burst(d, this.ctx!.currentTime, 0.03, 3000, 6, 1);
  }
}

export const sfx = new Sfx();
