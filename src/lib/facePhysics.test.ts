import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialFaceState,
  EXPRESSION_TARGETS,
  stepFacePhysics,
} from './facePhysics';

test('spring physics smoothly converges toward target expression without snapping', () => {
  const state = createInitialFaceState('neutral', 'oled');

  // After a single 16ms frame toward happy, values should move partway, not snap instantly
  stepFacePhysics(state, 1 / 60, {
    expression: 'happy',
    style: 'oled',
    gaze: { x: 0, y: 0 },
    speaking: false,
    speechAmplitude: 0,
    randomFn: () => 0.5,
  });

  assert.ok(
    state.channels.leftLowerLid.value > 0 &&
      state.channels.leftLowerLid.value < EXPRESSION_TARGETS.happy.leftLowerLid,
    'expected gradual spring interpolation on lower lid'
  );

  // After 90 frames (~1.5s), spring should settle close to happy crescent target
  for (let i = 0; i < 90; i++) {
    stepFacePhysics(state, 1 / 60, {
      expression: 'happy',
      style: 'oled',
      gaze: { x: 0, y: 0 },
      speaking: false,
      speechAmplitude: 0,
      randomFn: () => 0.5,
    });
  }

  assert.ok(
    Math.abs(state.channels.leftLowerLid.value - EXPRESSION_TARGETS.happy.leftLowerLid) < 0.05,
    'expected happy lower lid to converge near target'
  );
  assert.ok(
    Math.abs(state.channels.mouthCurve.value - EXPRESSION_TARGETS.happy.mouthCurve) < 0.05,
    'expected happy smile curve to converge near target'
  );
});

test('surprised expression triggers squash-then-expand overshoot impulse and cyan flare', () => {
  const state = createInitialFaceState('neutral', 'oled');

  stepFacePhysics(state, 1 / 60, {
    expression: 'surprised',
    style: 'oled',
    gaze: { x: 0, y: 0 },
    speaking: false,
    speechAmplitude: 0,
    randomFn: () => 0.5,
  });

  assert.ok(state.surprisedFlare > 0.8, 'expected surprised cyan flare to spike on transition');
  assert.ok(
    state.channels.leftEyeScaleY.velocity > 1,
    'expected upward expansion velocity after initial squash'
  );
});

test('speaking overlay animates mouth open while preserving eye emotion', () => {
  const state = createInitialFaceState('happy', 'oled');

  for (let i = 0; i < 45; i++) {
    stepFacePhysics(state, 1 / 60, {
      expression: 'happy',
      style: 'oled',
      gaze: { x: 0.4, y: -0.2 },
      speaking: true,
      speechAmplitude: 0.9,
      randomFn: () => 0.5,
    });
  }

  assert.ok(
    state.channels.mouthOpen.value > 0.5,
    'expected speaking overlay to open mouth in sync with speech amplitude'
  );
  assert.ok(
    state.channels.leftLowerLid.value > 0.5,
    'expected happy eye crescents to remain preserved during speech'
  );
});

test('style hot-swap smoothly crossfades style weights between OLED, Matrix, and Cyber', () => {
  const state = createInitialFaceState('neutral', 'oled');
  assert.equal(state.channels.styleOled.value, 1);
  assert.equal(state.channels.styleCyber.value, 0);

  for (let i = 0; i < 60; i++) {
    stepFacePhysics(state, 1 / 60, {
      expression: 'neutral',
      style: 'cyber',
      gaze: { x: 0, y: 0 },
      speaking: false,
      speechAmplitude: 0,
      randomFn: () => 0.5,
    });
  }

  assert.ok(state.channels.styleCyber.value > 0.92, 'expected cyber weight to converge toward 1');
  assert.ok(state.channels.styleOled.value < 0.08, 'expected oled weight to fade toward 0');
});
