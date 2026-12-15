import type { TtsMode } from '../types/robot';

export interface TtsSpeakOptions {
  text: string;
  mode: TtsMode;
  muted?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onModeNotice?: (notice: string) => void;
}

export interface TinyVocaModelStatus {
  available: boolean;
  checked: boolean;
  modelBasePath: string;
}

const TINYVOCA_MODEL_BASE_PATH = '/models/tinyvoca';
const TINYVOCA_MANIFEST_PATH = `${TINYVOCA_MODEL_BASE_PATH}/model.json`;
/** Slightly faster than the model's natural pace (1 = as predicted). */
const TINYVOCA_SPEED = 1.1;

/**
 * Modular Text-to-Speech adapter with:
 * 1. TinyVoca Local Mode (ready for local ONNX files under /public/models/tinyvoca/
 *    with Web Audio AnalyserNode amplitude extraction for real-time lip-sync).
 * 2. Browser Web Speech API fallback (active automatically when local ONNX models
 *    are not present yet, paired with a smooth procedural syllable-cadence envelope).
 */
export class RobotTtsService {
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timeDomainData: Uint8Array<ArrayBuffer> | null = null;
  private activeBufferSource: AudioBufferSourceNode | null = null;
  private activeGain: GainNode | null = null;

  private isSpeaking = false;
  private usingAnalyser = false;
  private speechStartedAt = 0;
  private estimatedDurationMs = 2400;
  private syllablePulse = 0;
  private lastBoundaryAt = 0;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private activeSessionId = 0;

  private tinyVocaStatus: TinyVocaModelStatus = {
    available: false,
    checked: false,
    modelBasePath: TINYVOCA_MODEL_BASE_PATH,
  };

  /**
   * Checks whether local TinyVoca ONNX model files have been placed in
   * /public/models/tinyvoca/ (served at /models/tinyvoca/).
   */
  public async checkTinyVocaAvailability(): Promise<TinyVocaModelStatus> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return this.tinyVocaStatus;
    }

    try {
      const response = await fetch(TINYVOCA_MANIFEST_PATH, { method: 'HEAD' });
      this.tinyVocaStatus = {
        available: response.ok,
        checked: true,
        modelBasePath: TINYVOCA_MODEL_BASE_PATH,
      };
    } catch {
      this.tinyVocaStatus = {
        available: false,
        checked: true,
        modelBasePath: TINYVOCA_MODEL_BASE_PATH,
      };
    }
    return this.tinyVocaStatus;
  }

  public getTinyVocaStatus(): TinyVocaModelStatus {
    return this.tinyVocaStatus;
  }

  /**
   * Ensures a Web Audio AudioContext + AnalyserNode graph exists for driving
   * the robot's speaking mouth amplitude from real audio playback.
   */
  private ensureAudioGraph(): { context: AudioContext; analyser: AnalyserNode } | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.audioContext) {
      this.audioContext = new AudioCtx();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;
      // The analyser is connected to a per-playback gain in playAudioBuffer(),
      // not directly here, so muting never permanently rewires the graph.
      this.timeDomainData = new Uint8Array(
        new ArrayBuffer(this.analyser.frequencyBinCount)
      );
    }

    if (this.audioContext.state === 'suspended') {
      void this.audioContext.resume().catch(() => {});
    }

    return this.analyser ? { context: this.audioContext, analyser: this.analyser } : null;
  }

  /**
   * Returns current normalized speech amplitude in [0, 1] at 60fps for RobotFace.
   * Uses real Web Audio AnalyserNode RMS when TinyVoca audio is playing, or a
   * smooth procedural syllable-cadence envelope during Web Speech fallback.
   */
  public getAmplitude(nowMs: number = performance.now()): number {
    if (!this.isSpeaking) {
      return 0;
    }

    if (this.usingAnalyser && this.analyser && this.timeDomainData) {
      this.analyser.getByteTimeDomainData(this.timeDomainData);
      let sumSquares = 0;
      for (let i = 0; i < this.timeDomainData.length; i++) {
        const centered = (this.timeDomainData[i] - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / this.timeDomainData.length);
      return Math.min(1, rms * 3.4);
    }

    // Procedural organic cadence envelope synchronized to utterance progress + word boundaries
    const elapsed = Math.max(0, nowMs - this.speechStartedAt);
    const t = elapsed / 1000;
    const fadeIn = Math.min(1, elapsed / 140);
    const remaining = Math.max(0, this.estimatedDurationMs - elapsed);
    const fadeOut = Math.min(1, remaining / 220);

    const timeSinceBoundary = (nowMs - this.lastBoundaryAt) / 1000;
    const boundaryBoost =
      this.lastBoundaryAt > 0 && timeSinceBoundary < 0.25
        ? Math.exp(-timeSinceBoundary * 11) * this.syllablePulse
        : 0;

    const syllableWave =
      0.34 +
      0.26 * Math.sin(t * 14.5) +
      0.18 * Math.sin(t * 23.2 + 0.9) +
      0.14 * Math.cos(t * 8.1);

    const pauseMod = Math.sin(t * 3.2) > -0.68 ? 1.0 : 0.22;
    const raw = (syllableWave * pauseMod + boundaryBoost) * fadeIn * fadeOut;
    return Math.max(0, Math.min(1, raw));
  }

  /**
   * Stops any active Web Speech or Web Audio playback cleanly.
   */
  public stop(): void {
    this.activeSessionId++;
    this.isSpeaking = false;
    this.usingAnalyser = false;
    this.syllablePulse = 0;

    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }

    if (this.activeBufferSource) {
      try {
        this.activeBufferSource.stop();
        this.activeBufferSource.disconnect();
      } catch {
        // Already stopped
      }
      this.activeBufferSource = null;
    }

    if (this.activeGain) {
      try {
        this.activeGain.disconnect();
      } catch {
        // Already disconnected
      }
      this.activeGain = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Nothing connected
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors in restricted environments
      }
    }
  }

  /**
   * Speaks the given text using either local TinyVoca ONNX inference (when model
   * files are present) or Browser Web Speech fallback.
   */
  public async speak(options: TtsSpeakOptions): Promise<void> {
    const text = options.text.trim();
    if (!text) return;

    this.stop();
    const sessionId = this.activeSessionId;

    if (options.mode === 'tinyvoca') {
      const status = await this.checkTinyVocaAvailability();
      if (sessionId !== this.activeSessionId) return;

      if (status.available) {
        const played = await this.speakWithTinyVoca(text, options, sessionId);
        if (played) return;
      } else {
        options.onModeNotice?.(
          'TinyVoca ONNX models not found in /public/models/tinyvoca/ — using Web Speech fallback.'
        );
      }
    }

    this.speakWithWebSpeech(text, options, sessionId);
  }

  /**
   * TinyVoca Local ONNX inference + Web Audio AnalyserNode playback hook.
   */
  private async speakWithTinyVoca(
    text: string,
    options: TtsSpeakOptions,
    sessionId: number
  ): Promise<boolean> {
    // This model only pronounces Arabic. Bail out early for English / sample
    // lines so they fall back to Web Speech without loading the 21 MB model.
    if (!/[\u0600-\u06FF]/.test(text)) {
      return false;
    }

    const graph = this.ensureAudioGraph();
    if (!graph) return false;

    try {
      const { synthesizeText } = await import('./tinyvoca/client');
      const pcm = await synthesizeText(text, TINYVOCA_SPEED);

      // A newer utterance started (or stop() was called) while we were synthesizing.
      if (sessionId !== this.activeSessionId) return true;
      if (!pcm || pcm.length === 0) return false;

      const buffer = graph.context.createBuffer(1, pcm.length, 24000);
      buffer.getChannelData(0).set(pcm);
      this.playAudioBuffer(buffer, options, sessionId);
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      options.onModeNotice?.(
        `TinyVoca synthesis failed (${detail}) — using Web Speech fallback.`
      );
      return false;
    }
  }

  /**
   * Helper ready for TinyVoca PCM playback: routes an AudioBuffer through the
   * Web Audio AnalyserNode so RobotFace mouth motion tracks real audio amplitude.
   */
  public playAudioBuffer(
    buffer: AudioBuffer,
    options: TtsSpeakOptions,
    sessionId: number = this.activeSessionId
  ): void {
    const graph = this.ensureAudioGraph();
    if (!graph || sessionId !== this.activeSessionId) return;

    const source = graph.context.createBufferSource();
    source.buffer = buffer;

    // Keep the analyser fed (so the mouth still animates) while silencing only
    // the destination output when muted. A fresh gain per playback avoids
    // permanently rewiring the shared analyser.
    const outputGain = graph.context.createGain();
    outputGain.gain.value = options.muted ? 0 : 1;
    source.connect(graph.analyser);
    graph.analyser.connect(outputGain);
    outputGain.connect(graph.context.destination);

    this.activeBufferSource = source;
    this.activeGain = outputGain;
    this.isSpeaking = true;
    this.usingAnalyser = true;
    this.speechStartedAt = performance.now();
    this.estimatedDurationMs = buffer.duration * 1000;
    options.onStart?.();

    source.onended = () => {
      if (this.activeGain === outputGain) {
        try {
          graph.analyser.disconnect(outputGain);
        } catch {
          // Already disconnected
        }
        try {
          outputGain.disconnect();
        } catch {
          // Already disconnected
        }
        this.activeGain = null;
      }

      if (sessionId !== this.activeSessionId) return;
      this.isSpeaking = false;
      this.usingAnalyser = false;
      this.activeBufferSource = null;
      options.onEnd?.();
    };

    source.start(0);
  }

  private speakWithWebSpeech(
    text: string,
    options: TtsSpeakOptions,
    sessionId: number
  ): void {
    const words = text.split(/\s+/).filter(Boolean).length;
    this.estimatedDurationMs = Math.max(2200, Math.min(7500, words * 330 + 750));
    this.speechStartedAt = performance.now();
    this.lastBoundaryAt = this.speechStartedAt;
    this.syllablePulse = 0.4;
    this.usingAnalyser = false;
    this.isSpeaking = true;
    options.onStart?.();

    const finish = () => {
      if (sessionId !== this.activeSessionId) return;
      if (this.fallbackTimer) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.isSpeaking = false;
      this.usingAnalyser = false;
      options.onEnd?.();
    };

    const hasSpeechSynthesis =
      !options.muted &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';

    if (!hasSpeechSynthesis) {
      this.fallbackTimer = setTimeout(finish, this.estimatedDurationMs);
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.12;
      utterance.pitch = 1.08;
      utterance.volume = 0.92;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /natural|google|samantha|aria|jenny/i.test(v.name)) ||
        voices.find((v) => /en/i.test(v.lang));
      if (preferred) {
        utterance.voice = preferred;
      }

      utterance.onboundary = () => {
        if (sessionId !== this.activeSessionId) return;
        this.lastBoundaryAt = performance.now();
        this.syllablePulse = 0.45;
      };

      utterance.onend = finish;
      utterance.onerror = () => {
        // Keep subtitle and animated mouth visible for natural reading cadence even if browser audio is blocked
        if (sessionId !== this.activeSessionId) return;
        const elapsed = performance.now() - this.speechStartedAt;
        const remaining = Math.max(400, this.estimatedDurationMs - elapsed);
        if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
        this.fallbackTimer = setTimeout(finish, remaining);
      };

      // Safety timeout in case headless browsers never fire utterance.onend
      this.fallbackTimer = setTimeout(finish, this.estimatedDurationMs + 1600);
      window.speechSynthesis.speak(utterance);
    } catch {
      this.fallbackTimer = setTimeout(finish, this.estimatedDurationMs);
    }
  }
}

export const robotTts = new RobotTtsService();
