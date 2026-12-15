import type { FaceStyle, GazePoint, RobotExpression } from '../types/robot';

export interface SpringChannel {
  value: number;
  velocity: number;
}

export interface SpringConfig {
  stiffness: number;
  damping: number;
}

export interface ExpressionTarget {
  leftEyeScaleX: number;
  leftEyeScaleY: number;
  rightEyeScaleX: number;
  rightEyeScaleY: number;
  leftEyeTilt: number;
  rightEyeTilt: number;
  leftUpperLid: number;
  rightUpperLid: number;
  leftLowerLid: number;
  rightLowerLid: number;
  headTilt: number;
  headOffsetY: number;
  pupilDilation: number;
  glowIntensity: number;
  orbitRingAlpha: number;
  gazeBiasX: number;
  gazeBiasY: number;
  mouthWidth: number;
  mouthOpen: number;
  mouthCurve: number;
  mouthWave: number;
}

export type FaceChannelKey = keyof ExpressionTarget | 'gazeX' | 'gazeY' | 'styleOled' | 'styleMatrix' | 'styleCyber' | 'speechAmp';

export interface FacePhysicsState {
  channels: Record<FaceChannelKey, SpringChannel>;
  expression: RobotExpression;
  style: FaceStyle;
  elapsedTime: number;
  blinkProgress: number; // 0 = open, 1 = fully closed
  blinkTimer: number;
  nextBlinkInterval: number;
  doubleBlinkQueued: boolean;
  surprisedFlare: number;
}

const DEFAULT_SPRING: SpringConfig = { stiffness: 155, damping: 17 };
const GAZE_SPRING: SpringConfig = { stiffness: 92, damping: 15 };
const MOUTH_SPRING: SpringConfig = { stiffness: 210, damping: 19 };
const STYLE_SPRING: SpringConfig = { stiffness: 110, damping: 18 };
const SPEECH_SPRING: SpringConfig = { stiffness: 320, damping: 22 };

export const EXPRESSION_TARGETS: Record<RobotExpression, ExpressionTarget> = {
  neutral: {
    leftEyeScaleX: 1.0,
    leftEyeScaleY: 1.0,
    rightEyeScaleX: 1.0,
    rightEyeScaleY: 1.0,
    leftEyeTilt: 0,
    rightEyeTilt: 0,
    leftUpperLid: 0.0,
    rightUpperLid: 0.0,
    leftLowerLid: 0.0,
    rightLowerLid: 0.0,
    headTilt: 0,
    headOffsetY: 0,
    pupilDilation: 1.0,
    glowIntensity: 1.0,
    orbitRingAlpha: 0.0,
    gazeBiasX: 0,
    gazeBiasY: 0,
    mouthWidth: 0.78,
    mouthOpen: 0.05,
    mouthCurve: 0.28,
    mouthWave: 0.0,
  },
  curious: {
    leftEyeScaleX: 1.13,
    leftEyeScaleY: 1.16,
    rightEyeScaleX: 0.88,
    rightEyeScaleY: 0.84,
    leftEyeTilt: -0.07,
    rightEyeTilt: 0.11,
    leftUpperLid: 0.0,
    rightUpperLid: 0.16,
    leftLowerLid: 0.04,
    rightLowerLid: 0.1,
    headTilt: 0.12,
    headOffsetY: -4,
    pupilDilation: 1.14,
    glowIntensity: 1.15,
    orbitRingAlpha: 0.15,
    gazeBiasX: 0.12,
    gazeBiasY: -0.06,
    mouthWidth: 0.36,
    mouthOpen: 0.44,
    mouthCurve: 0.02,
    mouthWave: 0.0,
  },
  happy: {
    leftEyeScaleX: 1.08,
    leftEyeScaleY: 1.04,
    rightEyeScaleX: 1.08,
    rightEyeScaleY: 1.04,
    leftEyeTilt: -0.04,
    rightEyeTilt: 0.04,
    leftUpperLid: 0.04,
    rightUpperLid: 0.04,
    leftLowerLid: 0.66,
    rightLowerLid: 0.66,
    headTilt: 0.03,
    headOffsetY: -6,
    pupilDilation: 1.12,
    glowIntensity: 1.26,
    orbitRingAlpha: 0.0,
    gazeBiasX: 0,
    gazeBiasY: -0.05,
    mouthWidth: 1.16,
    mouthOpen: 0.14,
    mouthCurve: 0.94,
    mouthWave: 0.0,
  },
  surprised: {
    leftEyeScaleX: 1.24,
    leftEyeScaleY: 1.28,
    rightEyeScaleX: 1.24,
    rightEyeScaleY: 1.28,
    leftEyeTilt: 0,
    rightEyeTilt: 0,
    leftUpperLid: 0.0,
    rightUpperLid: 0.0,
    leftLowerLid: 0.0,
    rightLowerLid: 0.0,
    headTilt: 0,
    headOffsetY: -10,
    pupilDilation: 1.38,
    glowIntensity: 1.52,
    orbitRingAlpha: 0.25,
    gazeBiasX: 0,
    gazeBiasY: -0.08,
    mouthWidth: 0.52,
    mouthOpen: 0.84,
    mouthCurve: -0.06,
    mouthWave: 0.0,
  },
  thinking: {
    leftEyeScaleX: 0.96,
    leftEyeScaleY: 0.92,
    rightEyeScaleX: 1.04,
    rightEyeScaleY: 0.98,
    leftEyeTilt: -0.04,
    rightEyeTilt: -0.06,
    leftUpperLid: 0.22,
    rightUpperLid: 0.12,
    leftLowerLid: 0.08,
    rightLowerLid: 0.04,
    headTilt: -0.06,
    headOffsetY: -3,
    pupilDilation: 0.92,
    glowIntensity: 1.12,
    orbitRingAlpha: 1.0,
    gazeBiasX: 0.54,
    gazeBiasY: -0.5,
    mouthWidth: 0.68,
    mouthOpen: 0.06,
    mouthCurve: -0.08,
    mouthWave: 1.0,
  },
  excited: {
    leftEyeScaleX: 1.15,
    leftEyeScaleY: 1.14,
    rightEyeScaleX: 1.15,
    rightEyeScaleY: 1.14,
    leftEyeTilt: -0.03,
    rightEyeTilt: 0.03,
    leftUpperLid: 0.0,
    rightUpperLid: 0.0,
    leftLowerLid: 0.28,
    rightLowerLid: 0.28,
    headTilt: 0.02,
    headOffsetY: -12,
    pupilDilation: 1.34,
    glowIntensity: 1.4,
    orbitRingAlpha: 0.35,
    gazeBiasX: 0,
    gazeBiasY: -0.06,
    mouthWidth: 1.32,
    mouthOpen: 0.48,
    mouthCurve: 1.0,
    mouthWave: 0.0,
  },
  sleepy: {
    leftEyeScaleX: 0.98,
    leftEyeScaleY: 0.92,
    rightEyeScaleX: 0.98,
    rightEyeScaleY: 0.92,
    leftEyeTilt: 0.06,
    rightEyeTilt: -0.06,
    leftUpperLid: 0.56,
    rightUpperLid: 0.56,
    leftLowerLid: 0.14,
    rightLowerLid: 0.14,
    headTilt: -0.07,
    headOffsetY: 10,
    pupilDilation: 0.82,
    glowIntensity: 0.68,
    orbitRingAlpha: 0.0,
    gazeBiasX: 0,
    gazeBiasY: 0.24,
    mouthWidth: 0.44,
    mouthOpen: 0.08,
    mouthCurve: 0.08,
    mouthWave: 0.0,
  },
};

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function stepSpring(
  channel: SpringChannel,
  target: number,
  dt: number,
  config: SpringConfig = DEFAULT_SPRING
): SpringChannel {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  const displacement = target - channel.value;
  const acceleration = displacement * config.stiffness - channel.velocity * config.damping;
  const nextVelocity = channel.velocity + acceleration * safeDt;
  const nextValue = channel.value + nextVelocity * safeDt;
  return {
    value: nextValue,
    velocity: nextVelocity,
  };
}

export function createInitialFaceState(
  expression: RobotExpression = 'neutral',
  style: FaceStyle = 'oled'
): FacePhysicsState {
  const target = EXPRESSION_TARGETS[expression];
  const makeChannel = (value: number): SpringChannel => ({ value, velocity: 0 });

  return {
    channels: {
      leftEyeScaleX: makeChannel(target.leftEyeScaleX),
      leftEyeScaleY: makeChannel(target.leftEyeScaleY),
      rightEyeScaleX: makeChannel(target.rightEyeScaleX),
      rightEyeScaleY: makeChannel(target.rightEyeScaleY),
      leftEyeTilt: makeChannel(target.leftEyeTilt),
      rightEyeTilt: makeChannel(target.rightEyeTilt),
      leftUpperLid: makeChannel(target.leftUpperLid),
      rightUpperLid: makeChannel(target.rightUpperLid),
      leftLowerLid: makeChannel(target.leftLowerLid),
      rightLowerLid: makeChannel(target.rightLowerLid),
      headTilt: makeChannel(target.headTilt),
      headOffsetY: makeChannel(target.headOffsetY),
      pupilDilation: makeChannel(target.pupilDilation),
      glowIntensity: makeChannel(target.glowIntensity),
      orbitRingAlpha: makeChannel(target.orbitRingAlpha),
      gazeBiasX: makeChannel(target.gazeBiasX),
      gazeBiasY: makeChannel(target.gazeBiasY),
      mouthWidth: makeChannel(target.mouthWidth),
      mouthOpen: makeChannel(target.mouthOpen),
      mouthCurve: makeChannel(target.mouthCurve),
      mouthWave: makeChannel(target.mouthWave),
      gazeX: makeChannel(0),
      gazeY: makeChannel(0),
      styleOled: makeChannel(style === 'oled' ? 1 : 0),
      styleMatrix: makeChannel(style === 'matrix' ? 1 : 0),
      styleCyber: makeChannel(style === 'cyber' ? 1 : 0),
      speechAmp: makeChannel(0),
    },
    expression,
    style,
    elapsedTime: 0,
    blinkProgress: 0,
    blinkTimer: 0,
    nextBlinkInterval: 3.1,
    doubleBlinkQueued: false,
    surprisedFlare: 0,
  };
}

export interface StepFaceInput {
  expression: RobotExpression;
  style: FaceStyle;
  gaze: GazePoint;
  speaking: boolean;
  speechAmplitude: number;
  reducedMotion?: boolean;
  randomFn?: () => number;
}

/**
 * Triggers expression-transition physical impulses (e.g., squash-then-expand overshoot
 * on surprised, subtle pop on excited) without snapping positions.
 */
export function applyExpressionImpulse(
  state: FacePhysicsState,
  nextExpression: RobotExpression
): void {
  if (state.expression === nextExpression) return;
  state.expression = nextExpression;

  if (nextExpression === 'surprised') {
    // Crisp squash-then-expand overshoot impulse + bright cyan flare
    state.channels.leftEyeScaleY.value *= 0.86;
    state.channels.rightEyeScaleY.value *= 0.86;
    state.channels.leftEyeScaleX.value *= 1.08;
    state.channels.rightEyeScaleX.value *= 1.08;
    state.channels.leftEyeScaleY.velocity = 6.2;
    state.channels.rightEyeScaleY.velocity = 6.2;
    state.channels.leftEyeScaleX.velocity = 4.5;
    state.channels.rightEyeScaleX.velocity = 4.5;
    state.channels.glowIntensity.velocity = 5.5;
    state.surprisedFlare = 1.0;
  } else if (nextExpression === 'excited') {
    state.channels.headOffsetY.velocity = -95;
    state.channels.leftEyeScaleY.velocity = 2.8;
    state.channels.rightEyeScaleY.velocity = 2.8;
  } else if (nextExpression === 'happy') {
    state.channels.mouthCurve.velocity = 3.2;
  } else if (nextExpression === 'curious') {
    state.channels.headTilt.velocity = 0.9;
  }
}

export function stepFacePhysics(
  state: FacePhysicsState,
  dt: number,
  input: StepFaceInput
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  const rand = input.randomFn ?? Math.random;
  state.elapsedTime += safeDt;

  if (state.expression !== input.expression) {
    applyExpressionImpulse(state, input.expression);
  }
  state.style = input.style;

  // Decay surprised cyan flare
  if (state.surprisedFlare > 0) {
    state.surprisedFlare = Math.max(0, state.surprisedFlare - safeDt * 2.4);
  }

  // Natural randomized blink state machine (slower when sleepy, paused in wide surprise)
  const blinkDuration = state.expression === 'sleepy' ? 0.34 : 0.17;
  state.blinkTimer += safeDt;

  if (state.blinkTimer >= state.nextBlinkInterval) {
    const blinkPhase = (state.blinkTimer - state.nextBlinkInterval) / blinkDuration;
    if (blinkPhase <= 1.0) {
      // Smooth sine bell curve for organic eyelid snap & reopen
      state.blinkProgress = Math.sin(blinkPhase * Math.PI);
    } else {
      state.blinkProgress = 0;
      state.blinkTimer = 0;
      if (state.doubleBlinkQueued) {
        state.doubleBlinkQueued = false;
        state.nextBlinkInterval = 0.16;
      } else {
        const isSleepy = state.expression === 'sleepy';
        const isSurprised = state.expression === 'surprised';
        const minGap = isSleepy ? 4.4 : isSurprised ? 5.2 : 2.3;
        const spread = isSleepy ? 3.2 : 3.4;
        state.nextBlinkInterval = minGap + rand() * spread;
        state.doubleBlinkQueued = !isSleepy && !isSurprised && rand() < 0.2;
      }
    }
  } else {
    state.blinkProgress = 0;
  }

  const base = EXPRESSION_TARGETS[input.expression];
  const t = state.elapsedTime;
  const motionScale = input.reducedMotion ? 0.15 : 1.0;

  // Subtle organic life: gentle breathing, excited micro-bounce, curious head sway
  const breath = Math.sin(t * 1.9) * 0.022 * motionScale;
  const excitedBounce =
    input.expression === 'excited'
      ? Math.abs(Math.sin(t * 7.8)) * -14 * motionScale
      : 0;
  const sleepySway =
    input.expression === 'sleepy'
      ? Math.sin(t * 0.9) * 0.035 * motionScale
      : 0;
  const thinkingDriftX =
    input.expression === 'thinking'
      ? Math.sin(t * 1.35) * 0.14 * motionScale
      : 0;
  const thinkingDriftY =
    input.expression === 'thinking'
      ? Math.cos(t * 1.05) * 0.07 * motionScale
      : 0;

  // Smooth gaze target combining detected person + expression bias
  const rawGazeX =
    input.expression === 'thinking'
      ? base.gazeBiasX + thinkingDriftX + input.gaze.x * 0.25
      : clamp(input.gaze.x + base.gazeBiasX, -1, 1);
  const rawGazeY =
    input.expression === 'thinking'
      ? base.gazeBiasY + thinkingDriftY + input.gaze.y * 0.2
      : clamp(input.gaze.y + base.gazeBiasY, -1, 1);

  const clampedSpeechAmp = input.speaking ? clamp(input.speechAmplitude, 0, 1) : 0;

  // Step all spring channels
  const c = state.channels;
  c.leftEyeScaleX = stepSpring(c.leftEyeScaleX, base.leftEyeScaleX + breath, safeDt, DEFAULT_SPRING);
  c.leftEyeScaleY = stepSpring(c.leftEyeScaleY, base.leftEyeScaleY + breath * 1.2, safeDt, DEFAULT_SPRING);
  c.rightEyeScaleX = stepSpring(c.rightEyeScaleX, base.rightEyeScaleX + breath, safeDt, DEFAULT_SPRING);
  c.rightEyeScaleY = stepSpring(c.rightEyeScaleY, base.rightEyeScaleY + breath * 1.2, safeDt, DEFAULT_SPRING);

  c.leftEyeTilt = stepSpring(c.leftEyeTilt, base.leftEyeTilt, safeDt, DEFAULT_SPRING);
  c.rightEyeTilt = stepSpring(c.rightEyeTilt, base.rightEyeTilt, safeDt, DEFAULT_SPRING);

  c.leftUpperLid = stepSpring(c.leftUpperLid, base.leftUpperLid, safeDt, DEFAULT_SPRING);
  c.rightUpperLid = stepSpring(c.rightUpperLid, base.rightUpperLid, safeDt, DEFAULT_SPRING);
  c.leftLowerLid = stepSpring(c.leftLowerLid, base.leftLowerLid, safeDt, DEFAULT_SPRING);
  c.rightLowerLid = stepSpring(c.rightLowerLid, base.rightLowerLid, safeDt, DEFAULT_SPRING);

  c.headTilt = stepSpring(c.headTilt, base.headTilt + sleepySway, safeDt, GAZE_SPRING);
  c.headOffsetY = stepSpring(
    c.headOffsetY,
    base.headOffsetY + excitedBounce + Math.sin(t * 1.45) * 4.5 * motionScale,
    safeDt,
    DEFAULT_SPRING
  );

  c.pupilDilation = stepSpring(c.pupilDilation, base.pupilDilation, safeDt, DEFAULT_SPRING);
  c.glowIntensity = stepSpring(
    c.glowIntensity,
    base.glowIntensity + state.surprisedFlare * 0.45 + clampedSpeechAmp * 0.18,
    safeDt,
    DEFAULT_SPRING
  );
  c.orbitRingAlpha = stepSpring(c.orbitRingAlpha, base.orbitRingAlpha, safeDt, GAZE_SPRING);

  c.gazeBiasX = stepSpring(c.gazeBiasX, base.gazeBiasX, safeDt, GAZE_SPRING);
  c.gazeBiasY = stepSpring(c.gazeBiasY, base.gazeBiasY, safeDt, GAZE_SPRING);
  c.gazeX = stepSpring(c.gazeX, rawGazeX, safeDt, GAZE_SPRING);
  c.gazeY = stepSpring(c.gazeY, rawGazeY, safeDt, GAZE_SPRING);

  c.speechAmp = stepSpring(c.speechAmp, clampedSpeechAmp, safeDt, SPEECH_SPRING);

  // Speaking overlay animates the mouth smoothly in sync with speech cadence while preserving eye emotion
  const speechMouthOpen = Math.max(base.mouthOpen, c.speechAmp.value * 0.82);
  const speechMouthWidth =
    base.mouthWidth * (1 + Math.sin(t * 14) * 0.08 * c.speechAmp.value);

  c.mouthWidth = stepSpring(c.mouthWidth, speechMouthWidth, safeDt, MOUTH_SPRING);
  c.mouthOpen = stepSpring(c.mouthOpen, speechMouthOpen, safeDt, MOUTH_SPRING);
  c.mouthCurve = stepSpring(c.mouthCurve, base.mouthCurve, safeDt, MOUTH_SPRING);
  c.mouthWave = stepSpring(c.mouthWave, base.mouthWave, safeDt, MOUTH_SPRING);

  // Smooth crossfade weights for hot-swapping Face Styles
  c.styleOled = stepSpring(c.styleOled, input.style === 'oled' ? 1 : 0, safeDt, STYLE_SPRING);
  c.styleMatrix = stepSpring(c.styleMatrix, input.style === 'matrix' ? 1 : 0, safeDt, STYLE_SPRING);
  c.styleCyber = stepSpring(c.styleCyber, input.style === 'cyber' ? 1 : 0, safeDt, STYLE_SPRING);
}
