import type { GazePoint } from '../types/robot';

export interface MotionAnalysisResult {
  /** Normalized horizontal position in [0, 1] across raw webcam frame */
  centerX: number;
  /** Normalized vertical position in [0, 1] across raw webcam frame */
  centerY: number;
  /** Fraction of pixels that changed significantly [0, 1] */
  motionRatio: number;
  /** True when sufficient human-scale presence/motion is detected */
  detected: boolean;
}

/**
 * Lightweight frame-difference motion & centroid detector.
 * Runs in <1ms on a downsampled 64x48 grayscale/RGBA buffer so eye tracking works
 * in any browser even when native FaceDetector API is unavailable.
 */
export function computeMotionCentroid(
  currentRgba: Uint8ClampedArray,
  previousRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  pixelDiffThreshold = 26,
  minMotionRatio = 0.018
): MotionAnalysisResult {
  const totalPixels = width * height;
  if (!previousRgba || previousRgba.length !== currentRgba.length || totalPixels === 0) {
    return { centerX: 0.5, centerY: 0.5, motionRatio: 0, detected: false };
  }

  let sumX = 0;
  let sumY = 0;
  let weightSum = 0;
  let changedPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dr = Math.abs(currentRgba[idx] - previousRgba[idx]);
      const dg = Math.abs(currentRgba[idx + 1] - previousRgba[idx + 1]);
      const db = Math.abs(currentRgba[idx + 2] - previousRgba[idx + 2]);
      const diff = (dr + dg + db) / 3;

      if (diff >= pixelDiffThreshold) {
        changedPixels++;
        const weight = diff - pixelDiffThreshold + 1;
        sumX += x * weight;
        sumY += y * weight;
        weightSum += weight;
      }
    }
  }

  const motionRatio = changedPixels / totalPixels;
  if (weightSum <= 0 || motionRatio < minMotionRatio) {
    return { centerX: 0.5, centerY: 0.5, motionRatio, detected: false };
  }

  return {
    centerX: sumX / weightSum / Math.max(1, width - 1),
    centerY: sumY / weightSum / Math.max(1, height - 1),
    motionRatio,
    detected: true,
  };
}

/**
 * Maps a normalized [0, 1] webcam frame point to [-1, 1] robot eye gaze.
 * Mirrors X by default for front-facing cameras so the robot makes intuitive eye contact.
 */
export function mapFramePointToGaze(
  normX: number,
  normY: number,
  mirrorX = true
): GazePoint {
  const clampedX = Math.max(0, Math.min(1, normX));
  const clampedY = Math.max(0, Math.min(1, normY));
  const x = (mirrorX ? 1 - clampedX : clampedX) * 2 - 1;
  const y = clampedY * 2 - 1;
  return {
    x: Math.max(-1, Math.min(1, x)),
    y: Math.max(-1, Math.min(1, y)),
  };
}

export function smoothGaze(current: GazePoint, target: GazePoint, alpha = 0.25): GazePoint {
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

export interface AttentionState {
  presenceSinceMs: number | null;
  lastSeenMs: number | null;
  lastCaptureMs: number;
  lastPosition: GazePoint | null;
}

export interface AttentionUpdateInput {
  nowMs: number;
  detected: boolean;
  position?: GazePoint;
  isBusy: boolean;
  dwellThresholdMs?: number;
  cooldownMs?: number;
  absenceResetMs?: number;
}

export interface AttentionUpdateResult {
  nextState: AttentionState;
  shouldCapture: boolean;
  dwellProgress: number; // 0..1
}

export function createAttentionState(): AttentionState {
  return {
    presenceSinceMs: null,
    lastSeenMs: null,
    lastCaptureMs: -Infinity,
    lastPosition: null,
  };
}

/**
 * Pure state machine deciding when a person has entered the frame and paused/focused
 * long enough to trigger a compressed frame capture to /api/observe.
 */
export function updateAttentionState(
  state: AttentionState,
  input: AttentionUpdateInput
): AttentionUpdateResult {
  const dwellThresholdMs = input.dwellThresholdMs ?? 1200;
  const cooldownMs = input.cooldownMs ?? 9000;
  const absenceResetMs = input.absenceResetMs ?? 1100;

  if (input.isBusy) {
    return {
      nextState: {
        ...state,
        presenceSinceMs: null,
      },
      shouldCapture: false,
      dwellProgress: 0,
    };
  }

  if (!input.detected) {
    const expired =
      state.lastSeenMs !== null && input.nowMs - state.lastSeenMs > absenceResetMs;
    return {
      nextState: expired
        ? { ...state, presenceSinceMs: null, lastPosition: null }
        : state,
      shouldCapture: false,
      dwellProgress: 0,
    };
  }

  const presenceSinceMs = state.presenceSinceMs ?? input.nowMs;
  const elapsedDwell = input.nowMs - presenceSinceMs;
  const inCooldown = input.nowMs - state.lastCaptureMs < cooldownMs;
  const dwellProgress = inCooldown
    ? 0
    : Math.max(0, Math.min(1, elapsedDwell / dwellThresholdMs));

  if (!inCooldown && elapsedDwell >= dwellThresholdMs) {
    return {
      nextState: {
        presenceSinceMs: null,
        lastSeenMs: input.nowMs,
        lastCaptureMs: input.nowMs,
        lastPosition: input.position ?? state.lastPosition,
      },
      shouldCapture: true,
      dwellProgress: 1,
    };
  }

  return {
    nextState: {
      presenceSinceMs,
      lastSeenMs: input.nowMs,
      lastCaptureMs: state.lastCaptureMs,
      lastPosition: input.position ?? state.lastPosition,
    },
    shouldCapture: false,
    dwellProgress,
  };
}
