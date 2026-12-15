import { useEffect, useRef } from 'react';
import {
  clamp,
  createInitialFaceState,
  stepFacePhysics,
  type FacePhysicsState,
} from '../lib/facePhysics';
import type { FaceStyle, GazePoint, RobotExpression } from '../types/robot';

export interface RobotFaceProps {
  expression: RobotExpression;
  style: FaceStyle;
  gaze: GazePoint;
  speaking: boolean;
  getSpeechAmplitude: (nowMs: number) => number;
  onPointerGaze?: (gaze: GazePoint) => void;
}

const BG_COLOR = '#070b14';
const ELECTRIC_BLUE = '#38bdf8';
const DEEP_BLUE = '#0ea5e9';
const BRIGHT_CYAN = '#bae6fd';

interface EyeGeom {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tilt: number;
  upperLid: number;
  lowerLid: number;
  gazeX: number;
  gazeY: number;
  pupilDilation: number;
  glow: number;
  orbitAlpha: number;
  isRight: boolean;
}

interface MouthGeom {
  cx: number;
  cy: number;
  width: number;
  open: number;
  curve: number;
  wave: number;
  speechAmp: number;
  glow: number;
  time: number;
}

function drawRoundedEyePath(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number
): void {
  // Smooth organic superellipse-like rounded rectangle for expressive OLED eyes
  const r = Math.min(rx, ry) * 0.78;
  ctx.beginPath();
  ctx.roundRect(-rx, -ry, rx * 2, ry * 2, r);
  ctx.closePath();
}

function drawOledEye(
  ctx: CanvasRenderingContext2D,
  eye: EyeGeom,
  time: number
): void {
  ctx.save();
  ctx.translate(eye.cx, eye.cy);
  ctx.rotate(eye.tilt);

  // Thinking / active subtle orbital ring around the eye
  if (eye.orbitAlpha > 0.02) {
    ctx.save();
    const orbitR = Math.max(eye.rx, eye.ry) * 1.24;
    const pulse = 0.72 + Math.sin(time * 3.4) * 0.28;
    ctx.globalAlpha *= eye.orbitAlpha * 0.55 * pulse;
    ctx.strokeStyle = ELECTRIC_BLUE;
    ctx.lineWidth = Math.max(2, orbitR * 0.024);
    ctx.rotate(time * (eye.isRight ? 0.9 : -0.7));
    const segs = 12;
    const step = (Math.PI * 2) / segs;
    for (let i = 0; i < segs; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, orbitR, i * step, i * step + step * 0.58);
      ctx.stroke();
    }

    // Small orbiting node dot
    ctx.fillStyle = BRIGHT_CYAN;
    ctx.beginPath();
    ctx.arc(orbitR, 0, Math.max(3, orbitR * 0.045), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft outer cyan bloom halo
  ctx.save();
  const haloRadius = Math.max(eye.rx, eye.ry) * (1.75 + eye.glow * 0.25);
  const halo = ctx.createRadialGradient(0, 0, eye.rx * 0.2, 0, 0, haloRadius);
  halo.addColorStop(0, `rgba(56, 189, 248, ${clamp(0.32 * eye.glow, 0, 0.55)})`);
  halo.addColorStop(0.5, `rgba(14, 165, 233, ${clamp(0.14 * eye.glow, 0, 0.26)})`);
  halo.addColorStop(1, 'rgba(7, 11, 20, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Clip everything inside the glowing eye contour
  ctx.save();
  drawRoundedEyePath(ctx, eye.rx, eye.ry);
  ctx.clip();

  // Inner depth electric-blue radial gradient shifted slightly toward gaze
  const gx = eye.gazeX * eye.rx * 0.34;
  const gy = eye.gazeY * eye.ry * 0.32;
  const coreRadius = Math.max(eye.rx, eye.ry) * 1.25;
  const coreGrad = ctx.createRadialGradient(
    gx,
    gy - eye.ry * 0.12,
    eye.rx * 0.06,
    gx * 0.4,
    gy * 0.4,
    coreRadius
  );
  coreGrad.addColorStop(0, '#e0f2fe');
  coreGrad.addColorStop(0.24, '#7dd3fc');
  coreGrad.addColorStop(0.58, ELECTRIC_BLUE);
  coreGrad.addColorStop(1, '#0284c7');

  ctx.fillStyle = coreGrad;
  ctx.fillRect(-eye.rx - 4, -eye.ry - 4, eye.rx * 2 + 8, eye.ry * 2 + 8);

  // Subtle luminous pupil / iris depth zone tracking gaze
  const pupilR = Math.min(eye.rx, eye.ry) * 0.36 * eye.pupilDilation;
  const pupilGrad = ctx.createRadialGradient(gx, gy, pupilR * 0.1, gx, gy, pupilR * 1.35);
  pupilGrad.addColorStop(0, 'rgba(224, 242, 254, 0.65)');
  pupilGrad.addColorStop(0.55, 'rgba(125, 211, 252, 0.28)');
  pupilGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = pupilGrad;
  ctx.beginPath();
  ctx.arc(gx, gy, pupilR * 1.35, 0, Math.PI * 2);
  ctx.fill();

  // Crisp optical specular catchlight
  ctx.fillStyle = 'rgba(240, 249, 255, 0.78)';
  ctx.beginPath();
  ctx.ellipse(
    gx - eye.rx * 0.24,
    gy - eye.ry * 0.26,
    eye.rx * 0.16,
    eye.ry * 0.11,
    -0.45,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.fillStyle = 'rgba(224, 242, 254, 0.45)';
  ctx.beginPath();
  ctx.arc(gx + eye.rx * 0.18, gy + eye.ry * 0.24, eye.rx * 0.06, 0, Math.PI * 2);
  ctx.fill();

  // Crisp subtle rim glow INSIDE the clip so eyelids cleanly mask it during blinks, happy crescents, and sleepy droop
  drawRoundedEyePath(ctx, eye.rx - 1, eye.ry - 1);
  ctx.strokeStyle = `rgba(186, 230, 253, ${clamp(0.32 * eye.glow, 0.12, 0.55)})`;
  ctx.lineWidth = Math.max(2, eye.rx * 0.032);
  ctx.stroke();

  // Upper eyelid mask (handles blinking & sleepy droop smoothly)
  if (eye.upperLid > 0.005) {
    const lidBottom = -eye.ry + eye.ry * 2.08 * clamp(eye.upperLid, 0, 1.05);
    const archCurve = eye.ry * 0.22 * (1 - eye.upperLid * 0.5);
    ctx.fillStyle = BG_COLOR;
    ctx.beginPath();
    ctx.moveTo(-eye.rx - 10, -eye.ry - 10);
    ctx.lineTo(eye.rx + 10, -eye.ry - 10);
    ctx.lineTo(eye.rx + 10, lidBottom);
    ctx.quadraticCurveTo(0, lidBottom + archCurve, -eye.rx - 10, lidBottom);
    ctx.closePath();
    ctx.fill();
  }

  // Lower eyelid mask (sweeps upward into warm crescent arches for Happy!)
  if (eye.lowerLid > 0.005) {
    const lidTop = eye.ry - eye.ry * 1.52 * clamp(eye.lowerLid, 0, 1);
    const crescentArch = eye.ry * 0.68 * eye.lowerLid;
    ctx.fillStyle = BG_COLOR;
    ctx.beginPath();
    ctx.moveTo(-eye.rx - 10, eye.ry + 10);
    ctx.lineTo(eye.rx + 10, eye.ry + 10);
    ctx.lineTo(eye.rx + 10, lidTop + crescentArch * 0.45);
    ctx.quadraticCurveTo(0, lidTop - crescentArch, -eye.rx - 10, lidTop + crescentArch * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();
}

function drawOledMouth(ctx: CanvasRenderingContext2D, mouth: MouthGeom): void {
  ctx.save();
  ctx.translate(mouth.cx, mouth.cy);

  const halfW = mouth.width * 0.5;
  const openH = mouth.open * mouth.width * 0.48;
  const curveY = mouth.curve * mouth.width * 0.24;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const buildPath = () => {
    ctx.beginPath();
    if (mouth.wave > 0.35 && mouth.open < 0.2) {
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = -halfW + u * mouth.width;
        const y =
          Math.sin(u * Math.PI * 3 + mouth.time * 3.2) *
          (mouth.width * 0.065) *
          mouth.wave;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else if (mouth.open > 0.18) {
      const upperY = -openH * 0.42 - curveY * 0.25;
      const lowerY = openH * 0.85 + curveY * 0.42;
      ctx.moveTo(-halfW, -curveY * 0.18);
      ctx.quadraticCurveTo(0, upperY, halfW, -curveY * 0.18);
      ctx.quadraticCurveTo(0, lowerY, -halfW, -curveY * 0.18);
      ctx.closePath();
    } else {
      ctx.moveTo(-halfW, -curveY * 0.22);
      ctx.quadraticCurveTo(0, curveY, halfW, -curveY * 0.22);
    }
  };

  if (mouth.open > 0.18 && !(mouth.wave > 0.35 && mouth.open < 0.2)) {
    const upperY = -openH * 0.42 - curveY * 0.25;
    const lowerY = openH * 0.85 + curveY * 0.42;

    // Soft outer optical bloom without expensive CPU shadowBlur
    buildPath();
    ctx.strokeStyle = `rgba(14, 165, 233, ${clamp(0.28 * mouth.glow, 0.12, 0.45)})`;
    ctx.lineWidth = Math.max(12, mouth.width * 0.18);
    ctx.stroke();

    buildPath();
    const mouthGrad = ctx.createLinearGradient(0, upperY, 0, lowerY);
    mouthGrad.addColorStop(0, '#0284c7');
    mouthGrad.addColorStop(0.55, '#0ea5e9');
    mouthGrad.addColorStop(1, '#7dd3fc');
    ctx.fillStyle = mouthGrad;
    ctx.fill();

    ctx.strokeStyle = BRIGHT_CYAN;
    ctx.lineWidth = Math.max(3, mouth.width * 0.052);
    ctx.stroke();
  } else {
    // Layered neon-free OLED optical bloom + crisp luminous core
    buildPath();
    ctx.strokeStyle = `rgba(14, 165, 233, ${clamp(0.22 * mouth.glow, 0.1, 0.38)})`;
    ctx.lineWidth = Math.max(16, mouth.width * 0.25);
    ctx.stroke();

    buildPath();
    ctx.strokeStyle = ELECTRIC_BLUE;
    ctx.lineWidth = Math.max(5.5, mouth.width * 0.105);
    ctx.stroke();

    buildPath();
    ctx.strokeStyle = BRIGHT_CYAN;
    ctx.lineWidth = Math.max(2.2, mouth.width * 0.04);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Computes whether a point (px, py) in eye-local coordinates falls inside the
 * morphed eye + eyelid contour so the Retro LED Matrix renders exact spring morphs.
 */
function sampleEyeMask(px: number, py: number, eye: EyeGeom): number {
  const nx = px / eye.rx;
  const ny = py / eye.ry;
  const d = Math.pow(Math.abs(nx), 2.8) + Math.pow(Math.abs(ny), 2.8);
  if (d > 1.0) return 0;

  if (eye.upperLid > 0.005) {
    const lidY = -1 + 2.04 * eye.upperLid + (1 - nx * nx) * 0.16 * (1 - eye.upperLid * 0.5);
    if (ny < lidY) return 0;
  }

  if (eye.lowerLid > 0.005) {
    const lidY = 1 - 1.48 * eye.lowerLid - (1 - nx * nx) * 0.62 * eye.lowerLid;
    if (ny > lidY) return 0;
  }

  const gx = eye.gazeX * 0.36;
  const gy = eye.gazeY * 0.34;
  const distToGaze = Math.hypot(nx - gx, ny - gy);
  return clamp(1.18 - distToGaze * 0.45, 0.72, 1.2);
}

interface LedSprites {
  unlit: HTMLCanvasElement;
  lit: HTMLCanvasElement;
  bright: HTMLCanvasElement;
}

let cachedLedSprites: LedSprites | null = null;

function getLedSprites(): LedSprites | null {
  if (cachedLedSprites) return cachedLedSprites;
  if (typeof document === 'undefined') return null;

  const makeSprite = (kind: 'unlit' | 'lit' | 'bright'): HTMLCanvasElement => {
    const size = 48;
    const half = size / 2;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const sctx = c.getContext('2d');
    if (!sctx) return c;

    if (kind === 'unlit') {
      sctx.fillStyle = 'rgba(30, 58, 95, 0.3)';
      sctx.beginPath();
      sctx.arc(half, half, 9, 0, Math.PI * 2);
      sctx.fill();
      return c;
    }

    // Phosphor outer halo baked cleanly into the sprite
    const halo = sctx.createRadialGradient(half, half, 4, half, half, half);
    halo.addColorStop(
      0,
      kind === 'bright' ? 'rgba(186, 230, 253, 0.92)' : 'rgba(56, 189, 248, 0.78)'
    );
    halo.addColorStop(0.42, 'rgba(14, 165, 233, 0.34)');
    halo.addColorStop(1, 'rgba(14, 165, 233, 0)');
    sctx.fillStyle = halo;
    sctx.fillRect(0, 0, size, size);

    // Crisp circular LED diode body
    sctx.fillStyle = kind === 'bright' ? BRIGHT_CYAN : ELECTRIC_BLUE;
    sctx.beginPath();
    sctx.arc(half, half, 12, 0, Math.PI * 2);
    sctx.fill();

    // Hot luminous diode center
    sctx.fillStyle = 'rgba(240, 249, 255, 0.88)';
    sctx.beginPath();
    sctx.arc(half, half, 5.2, 0, Math.PI * 2);
    sctx.fill();
    return c;
  };

  cachedLedSprites = {
    unlit: makeSprite('unlit'),
    lit: makeSprite('lit'),
    bright: makeSprite('bright'),
  };
  return cachedLedSprites;
}

function drawMatrixEye(
  ctx: CanvasRenderingContext2D,
  eye: EyeGeom,
  time: number
): void {
  const sprites = getLedSprites();
  if (!sprites) return;

  ctx.save();
  ctx.translate(eye.cx, eye.cy);
  ctx.rotate(eye.tilt);

  // Soft collective phosphor glow behind the LED grid
  const glowR = Math.max(eye.rx, eye.ry) * 1.55;
  const backingGlow = ctx.createRadialGradient(0, 0, eye.rx * 0.15, 0, 0, glowR);
  backingGlow.addColorStop(0, `rgba(14, 165, 233, ${clamp(0.24 * eye.glow, 0.08, 0.38)})`);
  backingGlow.addColorStop(1, 'rgba(7, 11, 20, 0)');
  ctx.fillStyle = backingGlow;
  ctx.beginPath();
  ctx.arc(0, 0, glowR, 0, Math.PI * 2);
  ctx.fill();

  const pitch = Math.max(12, Math.min(eye.rx, eye.ry) * 0.215);
  const spriteSize = pitch * 1.48;
  const halfSprite = spriteSize * 0.5;
  const cols = Math.ceil((eye.rx * 1.18) / pitch);
  const rows = Math.ceil((eye.ry * 1.18) / pitch);

  for (let row = -rows; row <= rows; row++) {
    const py = row * pitch;
    for (let col = -cols; col <= cols; col++) {
      const px = col * pitch;
      const distNorm = Math.hypot(px / (eye.rx * 1.18), py / (eye.ry * 1.18));
      if (distNorm > 1.06) continue;

      const intensity = sampleEyeMask(px, py, eye);
      const sprite =
        intensity > 1.0 ? sprites.bright : intensity > 0 ? sprites.lit : sprites.unlit;
      ctx.drawImage(sprite, px - halfSprite, py - halfSprite, spriteSize, spriteSize);
    }
  }

  // Subtle retro horizontal scanlines across the matrix face
  ctx.fillStyle = 'rgba(7, 11, 20, 0.22)';
  const scanStep = Math.max(5, pitch * 0.42);
  const scanOffset = (time * 12) % scanStep;
  for (let y = -eye.ry * 1.15 + scanOffset; y <= eye.ry * 1.15; y += scanStep) {
    ctx.fillRect(-eye.rx * 1.2, y, eye.rx * 2.4, 1.4);
  }

  // Thinking orbital LED ring dots
  if (eye.orbitAlpha > 0.04) {
    const ringR = Math.max(eye.rx, eye.ry) * 1.28;
    const count = 14;
    const orbSize = spriteSize * 0.65;
    const orbHalf = orbSize * 0.5;
    ctx.save();
    ctx.globalAlpha *= eye.orbitAlpha * 0.85;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + time * (eye.isRight ? 1.1 : -0.9);
      const x = Math.cos(angle) * ringR;
      const y = Math.sin(angle) * ringR;
      ctx.drawImage(sprites.lit, x - orbHalf, y - orbHalf, orbSize, orbSize);
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawMatrixMouth(ctx: CanvasRenderingContext2D, mouth: MouthGeom): void {
  const sprites = getLedSprites();
  if (!sprites) return;

  ctx.save();
  ctx.translate(mouth.cx, mouth.cy);

  const pitch = Math.max(10, mouth.width * 0.13);
  const spriteSize = pitch * 1.48;
  const halfSprite = spriteSize * 0.5;
  const cols = Math.max(5, Math.round(mouth.width / pitch));
  const halfCols = Math.floor(cols / 2);
  const rows = 3;

  const openH = mouth.open * mouth.width * 0.44;
  const curveY = mouth.curve * mouth.width * 0.24;

  for (let row = -rows; row <= rows; row++) {
    const py = row * pitch;
    for (let col = -halfCols - 1; col <= halfCols + 1; col++) {
      const px = col * pitch;
      const u = clamp(px / Math.max(1, mouth.width * 0.5), -1, 1);
      const inWidth = Math.abs(px) <= mouth.width * 0.54;

      let lit = false;
      if (inWidth) {
        if (mouth.wave > 0.35 && mouth.open < 0.2) {
          const targetY =
            Math.sin((u + 1) * Math.PI * 1.5 + mouth.time * 3.2) *
            (mouth.width * 0.075);
          lit = Math.abs(py - targetY) <= pitch * 0.56;
        } else if (mouth.open > 0.18) {
          const arch = 1 - u * u;
          const topY = -openH * 0.42 * arch - curveY * 0.18;
          const botY = (openH * 0.78 + curveY * 0.35) * arch - curveY * 0.12;
          lit = py >= topY - pitch * 0.36 && py <= botY + pitch * 0.36;
        } else {
          const smileY = curveY * (1 - u * u) - curveY * 0.25;
          lit = Math.abs(py - smileY) <= pitch * 0.58;
        }
      }

      if (lit) {
        ctx.drawImage(sprites.lit, px - halfSprite, py - halfSprite, spriteSize, spriteSize);
      } else if (Math.abs(row) <= 2 && Math.abs(col) <= halfCols) {
        ctx.drawImage(sprites.unlit, px - halfSprite, py - halfSprite, spriteSize, spriteSize);
      }
    }
  }

  ctx.restore();
}

function drawCyberEye(
  ctx: CanvasRenderingContext2D,
  eye: EyeGeom,
  time: number
): void {
  ctx.save();
  ctx.translate(eye.cx, eye.cy);
  ctx.rotate(eye.tilt);

  const outerR = Math.max(eye.rx, eye.ry) * 1.04;
  const scaleX = eye.rx / outerR;
  const scaleY = eye.ry / outerR;

  ctx.save();
  ctx.scale(scaleX, scaleY);

  // Soft outer HUD optical glow
  const glowGrad = ctx.createRadialGradient(0, 0, outerR * 0.35, 0, 0, outerR * 1.6);
  glowGrad.addColorStop(0, `rgba(56, 189, 248, ${clamp(0.24 * eye.glow, 0, 0.42)})`);
  glowGrad.addColorStop(1, 'rgba(7, 11, 20, 0)');
  ctx.fillStyle = glowGrad;
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 1.6, 0, Math.PI * 2);
  ctx.fill();

  // Clip inner cyber iris for eyelid shutter masking
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 1.15, 0, Math.PI * 2);
  ctx.clip();

  // Dark translucent glass lens backing
  const lensGrad = ctx.createRadialGradient(0, -outerR * 0.2, outerR * 0.1, 0, 0, outerR);
  lensGrad.addColorStop(0, 'rgba(14, 165, 233, 0.24)');
  lensGrad.addColorStop(0.7, 'rgba(12, 34, 62, 0.55)');
  lensGrad.addColorStop(1, 'rgba(7, 11, 20, 0.85)');
  ctx.fillStyle = lensGrad;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.fill();

  // Outer glowing segmented HUD ring (layered optical bloom instead of CPU shadowBlur)
  ctx.save();
  ctx.rotate(time * (eye.isRight ? 0.35 : -0.35));
  ctx.strokeStyle = `rgba(14, 165, 233, ${clamp(0.28 * eye.glow, 0.14, 0.44)})`;
  ctx.lineWidth = Math.max(8, outerR * 0.11);
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = ELECTRIC_BLUE;
  ctx.lineWidth = Math.max(2.6, outerR * 0.04);
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = BRIGHT_CYAN;
  ctx.lineWidth = Math.max(3.2, outerR * 0.05);
  for (let i = 0; i < 4; i++) {
    const start = i * (Math.PI / 2) + 0.18;
    ctx.beginPath();
    ctx.arc(0, 0, outerR * 0.84, start, start + 0.72);
    ctx.stroke();
  }
  ctx.restore();

  // Precision radial tick reticle (single batched path)
  ctx.save();
  ctx.rotate(-time * 0.22);
  const ticks = 24;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
  ctx.lineWidth = Math.max(1.2, outerR * 0.015);
  ctx.beginPath();
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * Math.PI * 2;
    const r1 = outerR * (i % 3 === 0 ? 0.66 : 0.71);
    const r2 = outerR * 0.77;
    ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
  }
  ctx.stroke();
  ctx.restore();

  // Gaze-tracked concentric optical iris + pupil core
  const gx = eye.gazeX * outerR * 0.28;
  const gy = eye.gazeY * outerR * 0.26;
  const irisR = outerR * 0.46 * clamp(eye.pupilDilation, 0.75, 1.35);

  ctx.save();
  ctx.translate(gx, gy);

  ctx.strokeStyle = `rgba(56, 189, 248, ${clamp(0.88 * eye.glow, 0.4, 1)})`;
  ctx.lineWidth = Math.max(2.2, outerR * 0.032);
  ctx.beginPath();
  ctx.arc(0, 0, irisR, 0, Math.PI * 2);
  ctx.stroke();

  // Rotating inner aperture ring
  ctx.save();
  ctx.rotate(time * (1.2 + eye.orbitAlpha * 2.2) * (eye.isRight ? 1 : -1));
  ctx.strokeStyle = BRIGHT_CYAN;
  ctx.lineWidth = Math.max(2, outerR * 0.028);
  ctx.setLineDash([irisR * 0.45, irisR * 0.25]);
  ctx.beginPath();
  ctx.arc(0, 0, irisR * 0.68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Glowing inner lens core
  const coreGrad = ctx.createRadialGradient(0, 0, irisR * 0.05, 0, 0, irisR * 0.54);
  coreGrad.addColorStop(0, '#f0f9ff');
  coreGrad.addColorStop(0.45, '#38bdf8');
  coreGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, irisR * 0.54, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Glass highlight crescent
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.3)';
  ctx.lineWidth = Math.max(2, outerR * 0.025);
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.89, -Math.PI * 0.82, -Math.PI * 0.42);
  ctx.stroke();

  // Upper eyelid HUD shutter
  if (eye.upperLid > 0.005) {
    const lidY = -outerR * 1.05 + outerR * 2.1 * clamp(eye.upperLid, 0, 1.05);
    ctx.fillStyle = BG_COLOR;
    ctx.beginPath();
    ctx.rect(-outerR * 1.2, -outerR * 1.2, outerR * 2.4, lidY + outerR * 1.2);
    ctx.fill();

    ctx.strokeStyle = ELECTRIC_BLUE;
    ctx.lineWidth = Math.max(2, outerR * 0.025);
    ctx.beginPath();
    ctx.moveTo(-outerR, lidY);
    ctx.lineTo(outerR, lidY);
    ctx.stroke();
  }

  // Lower eyelid crescent shutter (Happy smile arch)
  if (eye.lowerLid > 0.005) {
    const lidY = outerR * 1.02 - outerR * 1.48 * clamp(eye.lowerLid, 0, 1);
    const arch = outerR * 0.58 * eye.lowerLid;
    ctx.fillStyle = BG_COLOR;
    ctx.beginPath();
    ctx.moveTo(-outerR * 1.2, outerR * 1.2);
    ctx.lineTo(outerR * 1.2, outerR * 1.2);
    ctx.lineTo(outerR * 1.2, lidY + arch * 0.4);
    ctx.quadraticCurveTo(0, lidY - arch, -outerR * 1.2, lidY + arch * 0.4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = ELECTRIC_BLUE;
    ctx.lineWidth = Math.max(2, outerR * 0.026);
    ctx.beginPath();
    ctx.moveTo(-outerR * 0.94, lidY + arch * 0.35);
    ctx.quadraticCurveTo(0, lidY - arch, outerR * 0.94, lidY + arch * 0.35);
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();
  ctx.restore();
}

function drawCyberMouth(ctx: CanvasRenderingContext2D, mouth: MouthGeom): void {
  ctx.save();
  ctx.translate(mouth.cx, mouth.cy);

  const halfW = mouth.width * 0.68;
  const curveY = mouth.curve * mouth.width * 0.16;
  const energy = Math.max(mouth.speechAmp, mouth.open * 0.85, mouth.wave * 0.3);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-halfW * 1.12, 0);
  ctx.lineTo(halfW * 1.12, 0);
  ctx.stroke();

  const barCount = 19;
  const spacing = (halfW * 2) / (barCount - 1);
  const maxBarH = mouth.width * 0.34;

  // Batch outer bloom pass + crisp core pass (2 draw calls instead of 19 shadowBlur calls)
  ctx.lineCap = 'round';

  const drawBars = (lineWidth: number, strokeStyle: string | CanvasGradient) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 0; i < barCount; i++) {
      const norm = (i / (barCount - 1)) * 2 - 1;
      const windowFn = Math.pow(Math.cos(norm * Math.PI * 0.5), 1.35);
      const x = norm * halfW;
      const yBase = curveY * (1 - norm * norm) * 0.65;
      const harmonic =
        0.5 +
        0.32 * Math.sin(mouth.time * 13 + i * 0.85) +
        0.18 * Math.cos(mouth.time * 21 - i * 1.3);
      const barHalfH = Math.max(
        2.2,
        windowFn * maxBarH * (0.1 + energy * 0.95 * harmonic)
      );
      ctx.moveTo(x, yBase - barHalfH);
      ctx.lineTo(x, yBase + barHalfH);
    }
    ctx.stroke();
  };

  drawBars(
    Math.max(7, spacing * 0.88),
    `rgba(14, 165, 233, ${clamp(0.28 * mouth.glow, 0.14, 0.45)})`
  );
  drawBars(Math.max(3, spacing * 0.44), ELECTRIC_BLUE);
  drawBars(Math.max(1.4, spacing * 0.2), BRIGHT_CYAN);

  ctx.restore();
}

export function RobotFace({
  expression,
  style,
  gaze,
  speaking,
  getSpeechAmplitude,
  onPointerGaze,
}: RobotFaceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    expression,
    style,
    gaze,
    speaking,
    getSpeechAmplitude,
  });

  useEffect(() => {
    propsRef.current = {
      expression,
      style,
      gaze,
      speaking,
      getSpeechAmplitude,
    };
  }, [expression, style, gaze, speaking, getSpeechAmplitude]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const state: FacePhysicsState = createInitialFaceState(
      propsRef.current.expression,
      propsRef.current.style
    );

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    window.addEventListener('resize', resize);

    const ambientSprite = document.createElement('canvas');
    ambientSprite.width = 128;
    ambientSprite.height = 128;
    const ambCtx = ambientSprite.getContext('2d');
    if (ambCtx) {
      const grad = ambCtx.createRadialGradient(64, 64, 4, 64, 64, 64);
      grad.addColorStop(0, 'rgba(14, 165, 233, 0.16)');
      grad.addColorStop(0.55, 'rgba(11, 22, 46, 0.28)');
      grad.addColorStop(1, 'rgba(7, 11, 20, 0)');
      ambCtx.fillStyle = grad;
      ambCtx.fillRect(0, 0, 128, 128);
    }

    let rafId = 0;
    let lastNow = performance.now();

    const renderFrame = (now: number) => {
      const dt = (now - lastNow) / 1000;
      lastNow = now;

      const current = propsRef.current;
      const speechAmp = current.speaking ? current.getSpeechAmplitude(now) : 0;

      stepFacePhysics(state, dt, {
        expression: current.expression,
        style: current.style,
        gaze: current.gaze,
        speaking: current.speaking,
        speechAmplitude: speechAmp,
        reducedMotion,
      });

      const c = state.channels;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Sleek dark-slate / deep-navy background (#070b14) with subtle optical ambient radiance
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, width, height);

      const minDim = Math.min(width, height);
      const faceScale = clamp(minDim / 740, 0.44, 1.38);

      const centerX = width * 0.5 + c.gazeX.value * 24 * faceScale;
      const centerY =
        height * 0.47 + c.headOffsetY.value * faceScale + c.gazeY.value * 14 * faceScale;

      if (ambientSprite) {
        const glowRadius = 460 * faceScale;
        ctx.save();
        ctx.globalAlpha = clamp(0.75 * c.glowIntensity.value, 0.4, 1);
        ctx.drawImage(
          ambientSprite,
          centerX - glowRadius,
          centerY - 24 * faceScale - glowRadius,
          glowRadius * 2,
          glowRadius * 2
        );
        ctx.restore();
      }

      // Head container transform (tilt & subtle organic float)
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(c.headTilt.value);

      const eyeOffsetX = 166 * faceScale;
      const eyeOffsetY = -28 * faceScale;
      const baseRx = 86 * faceScale;
      const baseRy = 104 * faceScale;

      const effectiveLeftUpper = clamp(
        Math.max(c.leftUpperLid.value, state.blinkProgress),
        0,
        1
      );
      const effectiveRightUpper = clamp(
        Math.max(c.rightUpperLid.value, state.blinkProgress),
        0,
        1
      );

      const leftEye: EyeGeom = {
        cx: -eyeOffsetX,
        cy: eyeOffsetY,
        rx: baseRx * c.leftEyeScaleX.value,
        ry: baseRy * c.leftEyeScaleY.value,
        tilt: c.leftEyeTilt.value,
        upperLid: effectiveLeftUpper,
        lowerLid: clamp(c.leftLowerLid.value, 0, 1),
        gazeX: c.gazeX.value,
        gazeY: c.gazeY.value,
        pupilDilation: c.pupilDilation.value,
        glow: c.glowIntensity.value,
        orbitAlpha: c.orbitRingAlpha.value,
        isRight: false,
      };

      const rightEye: EyeGeom = {
        cx: eyeOffsetX,
        cy: eyeOffsetY,
        rx: baseRx * c.rightEyeScaleX.value,
        ry: baseRy * c.rightEyeScaleY.value,
        tilt: c.rightEyeTilt.value,
        upperLid: effectiveRightUpper,
        lowerLid: clamp(c.rightLowerLid.value, 0, 1),
        gazeX: c.gazeX.value,
        gazeY: c.gazeY.value,
        pupilDilation: c.pupilDilation.value,
        glow: c.glowIntensity.value,
        orbitAlpha: c.orbitRingAlpha.value,
        isRight: true,
      };

      const mouth: MouthGeom = {
        cx: c.gazeX.value * 10 * faceScale,
        cy: 142 * faceScale + c.gazeY.value * 6 * faceScale,
        width: 112 * faceScale * clamp(c.mouthWidth.value, 0.28, 1.55),
        open: clamp(c.mouthOpen.value, 0, 1),
        curve: clamp(c.mouthCurve.value, -1, 1.2),
        wave: clamp(c.mouthWave.value, 0, 1),
        speechAmp: clamp(c.speechAmp.value, 0, 1),
        glow: c.glowIntensity.value,
        time: state.elapsedTime,
      };

      // Hot-swappable Face Style rendering with smooth spring crossfade
      const wOled = clamp(c.styleOled.value, 0, 1);
      const wMatrix = clamp(c.styleMatrix.value, 0, 1);
      const wCyber = clamp(c.styleCyber.value, 0, 1);

      if (wOled > 0.015) {
        ctx.save();
        ctx.globalAlpha = wOled;
        drawOledEye(ctx, leftEye, state.elapsedTime);
        drawOledEye(ctx, rightEye, state.elapsedTime);
        drawOledMouth(ctx, mouth);
        ctx.restore();
      }

      if (wMatrix > 0.015) {
        ctx.save();
        ctx.globalAlpha = wMatrix;
        drawMatrixEye(ctx, leftEye, state.elapsedTime);
        drawMatrixEye(ctx, rightEye, state.elapsedTime);
        drawMatrixMouth(ctx, mouth);
        ctx.restore();
      }

      if (wCyber > 0.015) {
        ctx.save();
        ctx.globalAlpha = wCyber;
        drawCyberEye(ctx, leftEye, state.elapsedTime);
        drawCyberEye(ctx, rightEye, state.elapsedTime);
        drawCyberMouth(ctx, mouth);
        ctx.restore();
      }

      ctx.restore();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onPointerGaze) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    onPointerGaze({
      x: clamp(x, -1, 1),
      y: clamp(y, -1, 1),
    });
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid="robot-face-canvas"
      data-expression={expression}
      data-style={style}
      data-speaking={speaking ? 'true' : 'false'}
      onPointerMove={handlePointerMove}
      className="fixed inset-0 block w-screen h-screen touch-none"
      aria-label={`Animated robot companion face in ${style} style showing ${expression} expression`}
    />
  );
}
