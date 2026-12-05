import { useSettingsStore } from '../../store/settingsStore';

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  // Engine continuous nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Drift screech / brake scrub continuous nodes
  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  // Nitro continuous nodes
  private nitroSource: AudioBufferSourceNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;

  // Wind & road speed ambience nodes
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Car horn dual-tone continuous nodes
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private hornActive = false;

  // Gas pump fueling continuous nodes
  private fuelSource: AudioBufferSourceNode | null = null;
  private fuelFilter: BiquadFilterNode | null = null;
  private fuelGain: GainNode | null = null;
  private fuelPumpOsc: OscillatorNode | null = null;
  private fuelPumpOscGain: GainNode | null = null;
  private fuelingActive = false;

  private noiseBuffer: AudioBuffer | null = null;
  private engineRunning = false;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private lastCollisionMs = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.005, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.compressor);
      this.musicGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Generate reusable white noise buffer
      const bufferSize = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch((err) => {
        console.warn('AudioContext resume deferred until user gesture:', err);
      });
    }
    this.syncVolumes();
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  public syncVolumes() {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const settings = useSettingsStore.getState();
    const now = this.ctx.currentTime;
    const master = settings.muted ? 0 : settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(settings.sfxVolume, now, 0.04);
    this.musicGain.gain.setTargetAtTime(settings.musicVolume * 0.45, now, 0.04);
  }

  public startEngineLoop() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || this.engineRunning) return;
    this.engineRunning = true;

    const now = ctx.currentTime;

    // Dual detuned sawtooth/triangle engine synth
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.setValueAtTime(46, now);
    this.engineOsc2.frequency.setValueAtTime(92, now);

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.setValueAtTime(240, now);
    this.engineFilter.Q.setValueAtTime(2.6, now);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.setValueAtTime(0.075, now);

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);

    this.engineOsc1.start(now);
    this.engineOsc2.start(now);

    if (this.noiseBuffer) {
      // Tire screech / brake scrub loop
      this.screechSource = ctx.createBufferSource();
      this.screechSource.buffer = this.noiseBuffer;
      this.screechSource.loop = true;

      this.screechFilter = ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.setValueAtTime(1450, now);
      this.screechFilter.Q.setValueAtTime(7.0, now);

      this.screechGain = ctx.createGain();
      this.screechGain.gain.setValueAtTime(0, now);

      this.screechSource.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.sfxGain);
      this.screechSource.start(now);

      // Nitro whoosh loop
      this.nitroSource = ctx.createBufferSource();
      this.nitroSource.buffer = this.noiseBuffer;
      this.nitroSource.loop = true;

      this.nitroFilter = ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.setValueAtTime(620, now);
      this.nitroFilter.Q.setValueAtTime(1.8, now);

      this.nitroGain = ctx.createGain();
      this.nitroGain.gain.setValueAtTime(0, now);

      this.nitroSource.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.sfxGain);
      this.nitroSource.start(now);

      // Wind & road tyre rush ambience loop
      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = this.noiseBuffer;
      this.windSource.loop = true;

      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.setValueAtTime(320, now);
      this.windFilter.Q.setValueAtTime(0.85, now);

      this.windGain = ctx.createGain();
      this.windGain.gain.setValueAtTime(0, now);

      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.sfxGain);
      this.windSource.start(now);
    }
  }

  public updateEngine(
    rpmRatio: number,
    throttle: number,
    driftIntensity: number,
    nitroActive: boolean,
    paused: boolean,
    speedRatio = 0,
    braking = false
  ) {
    if (!this.ctx || !this.engineRunning) return;
    this.syncVolumes();
    const now = this.ctx.currentTime;

    if (paused) {
      this.engineGain?.gain.setTargetAtTime(0.015, now, 0.06);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.05);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.05);
      this.windGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const baseFreq = 42 + rpmRatio * 136;
    this.engineOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(220 + rpmRatio * 980 + throttle * 350, now, 0.05);
    this.engineGain?.gain.setTargetAtTime(0.068 + throttle * 0.072, now, 0.05);

    const brakeScrub = braking && speedRatio > 0.14 ? 0.045 : 0;
    const screechVol = Math.min(0.17, driftIntensity * 0.15 + brakeScrub);
    this.screechGain?.gain.setTargetAtTime(screechVol, now, 0.04);
    this.screechFilter?.frequency.setTargetAtTime(
      driftIntensity > 0.05 ? 1250 + driftIntensity * 550 : 680 + speedRatio * 340,
      now,
      0.05
    );

    this.nitroGain?.gain.setTargetAtTime(nitroActive ? 0.15 : 0, now, 0.04);
    this.nitroFilter?.frequency.setTargetAtTime(nitroActive ? 920 : 480, now, 0.06);

    const windVol = Math.min(0.085, Math.max(0, speedRatio - 0.10) * 0.09);
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(260 + speedRatio * 540, now, 0.08);
  }

  public stopEngineLoop() {
    if (!this.engineRunning) return;
    this.engineRunning = false;
    const stopNode = (node: AudioScheduledSourceNode | null) => {
      if (!node) return;
      try {
        node.stop();
      } catch (err) {
        console.warn('Audio node stop notice:', err);
      }
      node.disconnect();
    };

    stopNode(this.engineOsc1);
    stopNode(this.engineOsc2);
    stopNode(this.screechSource);
    stopNode(this.nitroSource);
    stopNode(this.windSource);

    this.engineFilter?.disconnect();
    this.engineGain?.disconnect();
    this.screechFilter?.disconnect();
    this.screechGain?.disconnect();
    this.nitroFilter?.disconnect();
    this.nitroGain?.disconnect();
    this.windFilter?.disconnect();
    this.windGain?.disconnect();

    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.screechSource = null;
    this.nitroSource = null;
    this.windSource = null;
    this.setHorn(false);
    this.setFuelingAudio(false);
  }

  public setHorn(active: boolean) {
    if (active === this.hornActive) return;
    this.hornActive = active;
    if (!active) {
      if (this.ctx && this.hornGain) {
        const now = this.ctx.currentTime;
        this.hornGain.gain.setTargetAtTime(0, now, 0.02);
      }
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    if (!this.hornGain || !this.hornOsc1 || !this.hornOsc2) {
      this.hornOsc1 = ctx.createOscillator();
      this.hornOsc2 = ctx.createOscillator();
      this.hornOsc1.type = 'sawtooth';
      this.hornOsc2.type = 'sawtooth';
      this.hornOsc1.frequency.setValueAtTime(392, now);
      this.hornOsc2.frequency.setValueAtTime(494, now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);

      this.hornGain = ctx.createGain();
      this.hornGain.gain.setValueAtTime(0, now);

      this.hornOsc1.connect(filter);
      this.hornOsc2.connect(filter);
      filter.connect(this.hornGain);
      this.hornGain.connect(this.sfxGain);
      this.hornOsc1.start(now);
      this.hornOsc2.start(now);
    }
    this.hornGain.gain.setTargetAtTime(0.16, now, 0.015);
  }

  public setFuelingAudio(active: boolean) {
    if (active === this.fuelingActive) return;
    this.fuelingActive = active;
    if (!active) {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.fuelGain?.gain.setTargetAtTime(0, now, 0.04);
        this.fuelPumpOscGain?.gain.setTargetAtTime(0, now, 0.04);
      }
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    if (!this.fuelSource && this.noiseBuffer) {
      this.fuelSource = ctx.createBufferSource();
      this.fuelSource.buffer = this.noiseBuffer;
      this.fuelSource.loop = true;

      this.fuelFilter = ctx.createBiquadFilter();
      this.fuelFilter.type = 'bandpass';
      this.fuelFilter.frequency.setValueAtTime(520, now);
      this.fuelFilter.Q.setValueAtTime(1.4, now);

      this.fuelGain = ctx.createGain();
      this.fuelGain.gain.setValueAtTime(0, now);

      this.fuelSource.connect(this.fuelFilter);
      this.fuelFilter.connect(this.fuelGain);
      this.fuelGain.connect(this.sfxGain);
      this.fuelSource.start(now);
    }
    if (!this.fuelPumpOsc) {
      this.fuelPumpOsc = ctx.createOscillator();
      this.fuelPumpOsc.type = 'sine';
      this.fuelPumpOsc.frequency.setValueAtTime(118, now);

      this.fuelPumpOscGain = ctx.createGain();
      this.fuelPumpOscGain.gain.setValueAtTime(0, now);
      this.fuelPumpOsc.connect(this.fuelPumpOscGain);
      this.fuelPumpOscGain.connect(this.sfxGain);
      this.fuelPumpOsc.start(now);
    }
    this.fuelGain?.gain.setTargetAtTime(0.085, now, 0.06);
    this.fuelPumpOscGain?.gain.setTargetAtTime(0.035, now, 0.06);
  }

  public playNozzleAttach() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.06);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playNozzleShutoff() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.085].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const t = now + offset;
      osc.frequency.setValueAtTime(idx === 0 ? 320 : 540, t);
      osc.frequency.exponentialRampToValueAtTime(120, t + 0.055);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.07);
    });
  }

  public playLowFuelChime() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [0, 0.16].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + offset;
      osc.frequency.setValueAtTime(880, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.13);
    });
  }

  public playBlinkerTick(on: boolean) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 1180 : 890, now);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.028);
  }

  public playGearShift() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.07);
    gain.gain.setValueAtTime(0.10, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playCollision(intensity = 0.7) {
    const nowPerf = performance.now();
    if (nowPerf - this.lastCollisionMs < 140) return;
    this.lastCollisionMs = nowPerf;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const vol = Math.min(0.42, Math.max(0.08, intensity * 0.34));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(780, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.55, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  public playCountdownBeep(isGo = false) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isGo ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.36 : 0.18));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.38 : 0.2));
  }

  public playFinishFanfare() {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.34);
    });
  }

  public playUiClick(pitch = 620) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.65, now + 0.045);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public startMusic() {
    const ctx = this.ensureContext();
    if (!ctx || this.musicTimer !== null) return;
    const bassLine = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];
    const arpLine = [220, 261.63, 329.63, 392.0, 440, 392.0, 329.63, 261.63];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      const settings = useSettingsStore.getState();
      if (settings.muted || settings.musicVolume <= 0.01) return;

      const now = this.ctx.currentTime;
      const step = this.musicStep % 8;
      this.musicStep += 1;

      const bassOsc = this.ctx.createOscillator();
      const bassFilter = this.ctx.createBiquadFilter();
      const bassGain = this.ctx.createGain();
      bassOsc.type = 'sawtooth';
      bassOsc.frequency.setValueAtTime(bassLine[step], now);
      bassFilter.type = 'lowpass';
      bassFilter.frequency.setValueAtTime(340, now);
      bassGain.gain.setValueAtTime(0.075, now);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      bassOsc.connect(bassFilter);
      bassFilter.connect(bassGain);
      bassGain.connect(this.musicGain);
      bassOsc.start(now);
      bassOsc.stop(now + 0.23);

      if (step % 2 === 0) {
        const arpOsc = this.ctx.createOscillator();
        const arpGain = this.ctx.createGain();
        arpOsc.type = 'triangle';
        arpOsc.frequency.setValueAtTime(arpLine[(step / 2) % arpLine.length], now);
        arpGain.gain.setValueAtTime(0.032, now);
        arpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        arpOsc.connect(arpGain);
        arpGain.connect(this.musicGain);
        arpOsc.start(now);
        arpOsc.stop(now + 0.2);
      }
    }, 240);
  }

  public stopMusic() {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

export const soundEngine = new ProceduralSoundEngine();
