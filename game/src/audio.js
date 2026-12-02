// Sound, all WebAudio, no assets: an engine hum that follows speed, a
// countdown beep, a go chord, a sector chime, a pad whoosh, a lap sting, a
// scrape and a finish fanfare. Nothing loads over the network.
export function createSounds() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let noiseSrc = null;
  let noiseGain = null;
  let muted = false;
  let unlocked = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
      // Engine: two detuned saws through a low-pass, plus filtered noise
      // for the wind. Started once, retuned every frame.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      const engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sawtooth';
      engineOsc2.frequency.value = 91;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(filter);
      engineOsc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      const len = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buffer;
      noiseSrc.loop = true;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 800;
      noiseGain = ctx.createGain();
      noiseGain.gain.value = 0;
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start();
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type, vol, when = 0) {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, vol, freq) {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseSrc.buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  return {
    get muted() {
      return muted;
    },
    unlock() {
      unlocked = true;
      if (ensure() && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    beep(n) {
      tone(n === 1 ? 880 : 660, 0.18, 'square', 0.25);
    },
    go() {
      tone(523, 0.12, 'square', 0.25);
      tone(659, 0.12, 'square', 0.25, 0.1);
      tone(784, 0.3, 'square', 0.3, 0.2);
    },
    checkpoint() {
      tone(1046, 0.12, 'sine', 0.3);
      tone(1318, 0.18, 'sine', 0.25, 0.08);
    },
    pad() {
      noiseBurst(0.35, 0.3, 2400);
      tone(392, 0.25, 'sine', 0.2);
    },
    lap() {
      tone(659, 0.1, 'square', 0.22);
      tone(880, 0.1, 'square', 0.22, 0.09);
      tone(1046, 0.22, 'square', 0.25, 0.18);
    },
    scrape() {
      noiseBurst(0.25, 0.35, 900);
    },
    finish() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.3, i * 0.12));
    },
    /** Called every frame: engine pitch follows speed, wind follows speed. */
    update(speed, topSpeed, drifting, boosting, racing) {
      if (!ensure()) return;
      if (!unlocked) return;
      const ratio = Math.max(0, Math.min(1, speed / topSpeed));
      const t = ctx.currentTime;
      engineGain.gain.setTargetAtTime(racing ? 0.05 + ratio * 0.06 : 0, t, 0.08);
      engineOsc.frequency.setTargetAtTime(55 + ratio * 165 + (boosting ? 40 : 0), t, 0.05);
      noiseGain.gain.setTargetAtTime(racing ? ratio * ratio * 0.09 + (drifting ? 0.05 : 0) : 0, t, 0.1);
    },
  };
}
