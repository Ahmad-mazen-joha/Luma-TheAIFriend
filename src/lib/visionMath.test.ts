import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMotionCentroid,
  createAttentionState,
  mapFramePointToGaze,
  updateAttentionState,
} from './visionMath';

test('computeMotionCentroid locates moving subject in frame quadrant', () => {
  const width = 20;
  const height = 10;
  const prev = new Uint8ClampedArray(width * height * 4);
  const curr = new Uint8ClampedArray(width * height * 4);

  // Paint a bright moving block near the right side (x=15..18, y=2..5)
  for (let y = 2; y <= 5; y++) {
    for (let x = 15; x <= 18; x++) {
      const idx = (y * width + x) * 4;
      curr[idx] = 220;
      curr[idx + 1] = 220;
      curr[idx + 2] = 220;
      curr[idx + 3] = 255;
    }
  }

  const result = computeMotionCentroid(curr, prev, width, height);
  assert.equal(result.detected, true);
  assert.ok(result.centerX > 0.7, `expected centroid on right side, got ${result.centerX}`);
  assert.ok(result.centerY < 0.5, `expected centroid in upper half, got ${result.centerY}`);
});

test('mapFramePointToGaze mirrors X for intuitive user-facing eye contact', () => {
  const leftSideRaw = mapFramePointToGaze(0.1, 0.5, true);
  assert.ok(leftSideRaw.x > 0.7, 'left side of raw frame should map to positive mirrored gaze');
  assert.equal(Math.round(leftSideRaw.y * 100), 0);
});

test('attention dwell state machine triggers capture after dwell and enforces cooldown', () => {
  let state = createAttentionState();

  const step1 = updateAttentionState(state, {
    nowMs: 1000,
    detected: true,
    position: { x: 0.1, y: 0 },
    isBusy: false,
    dwellThresholdMs: 1200,
    cooldownMs: 9000,
  });
  state = step1.nextState;
  assert.equal(step1.shouldCapture, false);

  const step2 = updateAttentionState(state, {
    nowMs: 2300,
    detected: true,
    position: { x: 0.1, y: 0 },
    isBusy: false,
    dwellThresholdMs: 1200,
    cooldownMs: 9000,
  });
  state = step2.nextState;
  assert.equal(step2.shouldCapture, true);

  // Within cooldown window, should not capture again
  const step3 = updateAttentionState(state, {
    nowMs: 4500,
    detected: true,
    position: { x: 0.1, y: 0 },
    isBusy: false,
    dwellThresholdMs: 1200,
    cooldownMs: 9000,
  });
  assert.equal(step3.shouldCapture, false);
});
