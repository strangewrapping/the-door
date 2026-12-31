/**
 * Procedural Web Audio synthesizer (100% offline, zero external files)
 * Generates radiation pain scream, Geiger counter static bursts,
 * keycard swipe beeps, and blast-door hydraulic hiss.
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Short electronic beep when swiping the keycard on a door reader.
   */
  playCardBeep(opened = true) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(opened ? 920 : 520, now);
    osc.frequency.exponentialRampToValueAtTime(opened ? 1320 : 340, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  /**
   * Heavy metallic/pneumatic hiss when a blast door slides open or slams shut.
   */
  playDoorSlide(isSlam = false) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = isSlam ? 0.42 : 0.55;

    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isSlam ? 260 : 420, now);
    filter.frequency.exponentialRampToValueAtTime(isSlam ? 90 : 180, now + dur);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isSlam ? 0.28 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  /**
   * Clean high-tech pneumatic glass-door slide chime for Safe Room transparent barriers.
   */
  playGlassSlide() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /**
   * Short warning ping when radiation is spotted safely behind the transparent glass door.
   */
  playShieldBlockPing() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180 - i * 160, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.1, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  /**
   * Visceral radiation exposure scream + intense Geiger counter burst + low impact thud.
   */
  playRadiationScream() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = 1.35;

    // 1. Vocal-formant pain scream (glottal sawtooth + vibrato + breathy rasp through F1/F2 vocal formants)
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(0.42, now + 0.06);
    masterGain.gain.setValueAtTime(0.38, now + 0.45);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    masterGain.connect(ctx.destination);

    // Glottal source 1 (pitch rises sharply in shock, then drops in agony)
    const vocalOsc = ctx.createOscillator();
    vocalOsc.type = 'sawtooth';
    vocalOsc.frequency.setValueAtTime(340, now);
    vocalOsc.frequency.exponentialRampToValueAtTime(640, now + 0.12);
    vocalOsc.frequency.exponentialRampToValueAtTime(480, now + 0.55);
    vocalOsc.frequency.exponentialRampToValueAtTime(210, now + dur);

    // Slight harsh vibrato/tremolo on pitch
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(19, now);
    lfoGain.gain.setValueAtTime(24, now);
    lfo.connect(lfoGain);
    lfoGain.connect(vocalOsc.frequency);

    // Breathy scream rasp noise
    const noiseLen = Math.floor(ctx.sampleRate * dur);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      nd[i] = Math.random() * 2 - 1;
    }
    const raspNoise = ctx.createBufferSource();
    raspNoise.buffer = noiseBuf;
    const raspGain = ctx.createGain();
    raspGain.gain.setValueAtTime(0.45, now);
    raspNoise.connect(raspGain);

    // Mix glottal + rasp into two parallel vocal formant filters ("AAAHH!" formants ~750Hz & ~1350Hz)
    const mixNode = ctx.createGain();
    vocalOsc.connect(mixNode);
    raspGain.connect(mixNode);

    const formant1 = ctx.createBiquadFilter();
    formant1.type = 'bandpass';
    formant1.frequency.setValueAtTime(820, now);
    formant1.frequency.exponentialRampToValueAtTime(620, now + dur);
    formant1.Q.value = 4.2;

    const formant2 = ctx.createBiquadFilter();
    formant2.type = 'bandpass';
    formant2.frequency.setValueAtTime(1480, now);
    formant2.frequency.exponentialRampToValueAtTime(1050, now + dur);
    formant2.Q.value = 5.0;

    // Slight distortion waveshaper for raw scream grit
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 3.2);
    }
    shaper.curve = curve;

    mixNode.connect(formant1);
    mixNode.connect(formant2);
    formant1.connect(shaper);
    formant2.connect(shaper);
    shaper.connect(masterGain);

    vocalOsc.start(now);
    lfo.start(now);
    raspNoise.start(now);
    vocalOsc.stop(now + dur);
    lfo.stop(now + dur);
    raspNoise.stop(now + dur);

    // 2. Rapid Geiger counter crackle burst
    for (let i = 0; i < 26; i++) {
      const t = now + Math.random() * 1.1;
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'square';
      clickOsc.frequency.setValueAtTime(2200 + Math.random() * 1800, t);
      clickGain.gain.setValueAtTime(0.14, t);
      clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
      clickOsc.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickOsc.start(t);
      clickOsc.stop(t + 0.014);
    }

    // 3. Low shockwave thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(110, now);
    thump.frequency.exponentialRampToValueAtTime(32, now + 0.35);
    thumpGain.gain.setValueAtTime(0.36, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.4);
  }
}

export const soundEngine = new SoundEngine();
