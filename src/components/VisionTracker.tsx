'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import {
  computeMotionCentroid,
  createAttentionState,
  mapFramePointToGaze,
  smoothGaze,
  updateAttentionState,
} from '../lib/visionMath';
import type { GazePoint } from '../types/robot';

interface DetectedFaceLike {
  boundingBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

interface FaceDetectorLike {
  detect(image: HTMLVideoElement): Promise<DetectedFaceLike[]>;
}

declare global {
  interface Window {
    FaceDetector?: new (options?: {
      fastMode?: boolean;
      maxDetectedFaces?: number;
    }) => FaceDetectorLike;
  }
}

export type VisionTrackerMethod = 'face-landmarker' | 'face-detector' | 'motion-centroid';

export interface VisionTrackerHandle {
  /** Captures the current webcam frame as a JPEG data URL ('' if not ready). */
  captureFrame: () => string;
}

export interface VisionTrackerProps {
  stream: MediaStream | null;
  enabled: boolean;
  isBusy: boolean;
  onGazeUpdate: (gaze: GazePoint) => void;
  onPresenceChange?: (present: boolean, method: VisionTrackerMethod) => void;
  /** True when a face is present and looking toward the camera. */
  onFacingChange?: (facing: boolean) => void;
  onAttentionCapture: (imageBase64: string) => void;
}

const ANALYSIS_WIDTH = 64;
const ANALYSIS_HEIGHT = 48;
const CAPTURE_WIDTH = 640;
const CAPTURE_HEIGHT = 480;

/**
 * Headless webcam computer-vision & attention loop.
 *
 * Primary detector: MediaPipe Face Landmarker (in-browser wasm), which lets us
 * tell whether a face is actually looking at the robot. Falls back to the
 * native FaceDetector API, then to frame-difference motion tracking.
 */
export const VisionTracker = forwardRef<VisionTrackerHandle, VisionTrackerProps>(
  function VisionTracker(
    {
      stream,
      enabled,
      isBusy,
      onGazeUpdate,
      onPresenceChange,
      onFacingChange,
      onAttentionCapture,
    },
    ref
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const captureFrameRef = useRef<() => string>(() => '');
    const callbacksRef = useRef({
      isBusy,
      onGazeUpdate,
      onPresenceChange,
      onFacingChange,
      onAttentionCapture,
    });

    useEffect(() => {
      callbacksRef.current = {
        isBusy,
        onGazeUpdate,
        onPresenceChange,
        onFacingChange,
        onAttentionCapture,
      };
    }, [isBusy, onGazeUpdate, onPresenceChange, onFacingChange, onAttentionCapture]);

    useImperativeHandle(
      ref,
      () => ({
        captureFrame: () => captureFrameRef.current(),
      }),
      []
    );

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !stream || !enabled) {
        if (video) {
          video.srcObject = null;
        }
        captureFrameRef.current = () => '';
        return;
      }

      video.srcObject = stream;
      void video.play().catch(() => {});

      const analysisCanvas = document.createElement('canvas');
      analysisCanvas.width = ANALYSIS_WIDTH;
      analysisCanvas.height = ANALYSIS_HEIGHT;
      const analysisCtx = analysisCanvas.getContext('2d', { willReadFrequently: true });

      const captureCanvas = document.createElement('canvas');
      captureCanvas.width = CAPTURE_WIDTH;
      captureCanvas.height = CAPTURE_HEIGHT;
      const captureCtx = captureCanvas.getContext('2d');

      let faceDetector: FaceDetectorLike | null = null;
      if (typeof window !== 'undefined' && typeof window.FaceDetector === 'function') {
        try {
          faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
        } catch {
          faceDetector = null;
        }
      }

      let faceLandmarker: FaceLandmarker | null = null;
      let landmarkerReady = false;
      let lastVideoTimestamp = 0;
      let facingStable = false;
      let facingTrueSince: number | null = null;
      let facingFalseSince: number | null = null;

      let previousFrame: Uint8ClampedArray | null = null;
      let currentGaze: GazePoint = { x: 0, y: 0 };
      let attentionState = createAttentionState();
      let cancelled = false;
      let inFlight = false;

      const captureFrameBase64 = (): string => {
        if(!captureCtx || video.readyState < 2) return '';
        captureCtx.drawImage(video, 0, 0, CAPTURE_WIDTH, CAPTURE_HEIGHT);
        return captureCanvas.toDataURL('image/jpeg', 0.72);
      };
      captureFrameRef.current = captureFrameBase64;

      const reportFacing = (rawFacing: boolean, nowMs: number) => {
        if (rawFacing) {
          facingFalseSince = null;
          if (facingTrueSince === null) {
            facingTrueSince = nowMs;
          }
          if (!facingStable && nowMs - facingTrueSince >= 300) {
            facingStable = true;
            console.info('[VisionTracker] facing stable = true');
            callbacksRef.current.onFacingChange?.(true);
          }
        } else {
          facingTrueSince = null;
          if (facingFalseSince === null) {
            facingFalseSince = nowMs;
          }


          if (facingStable && nowMs - facingFalseSince >= 900) {
            facingStable = false;
            console.info('[VisionTracker] facing stable = false');
            callbacksRef.current.onFacingChange?.(false);
          }
        }
      };

      const loadLandmarker = async () => {
        try {
          const mp = await import('@mediapipe/tasks-vision');
          const fileset = await mp.FilesetResolver.forVisionTasks('/mediapipe/wasm');
          const baseOptions = {
            modelAssetPath: '/models/mediapipe/face_landmarker.task',
            delegate: 'GPU' as const,
          };
          const options = {
            baseOptions,
            runningMode: 'VIDEO' as const,
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          };

          try {
            faceLandmarker = await mp.FaceLandmarker.createFromOptions(fileset, options);
          } catch {
            faceLandmarker = await mp.FaceLandmarker.createFromOptions(fileset, {
              ...options,
              baseOptions: { ...baseOptions, delegate: 'CPU' as const },
            });
          }
          landmarkerReady = true;
          console.info('[VisionTracker] MediaPipe face landmarker ready');
        } catch (error) {
          // Keep the FaceDetector / motion fallback.
          console.warn(
            '[VisionTracker] MediaPipe unavailable, using FaceDetector/motion fallback',
            error
          );
          faceLandmarker = null;
          landmarkerReady = false;
        }
      };
      void loadLandmarker();

      const tick = async () => {
        if (cancelled || inFlight || video.readyState < 2 || !analysisCtx) return;
        inFlight = true;

        try {
          let detected = false;
          let normX = 0.5;
          let normY = 0.5;
          let method: VisionTrackerMethod = 'motion-centroid';
          let rawFacing = false;
          const nowMs = performance.now();

          // 1) MediaPipe face landmarks (preferred).
          if (faceLandmarker && landmarkerReady && video.videoWidth > 0) {
            try {
              const timestamp =
                nowMs <= lastVideoTimestamp ? lastVideoTimestamp + 1 : nowMs;
              lastVideoTimestamp = timestamp;
              const result: FaceLandmarkerResult = faceLandmarker.detectForVideo(
                video,
                timestamp
              );
              const landmarks = result.faceLandmarks?.[0];
              const nose = landmarks?.[1];
              if (landmarks?.length && nose) {
                normX = nose.x;
                normY = nose.y;
                detected = true;
                method = 'face-landmarker';
                rawFacing = isLookingAtCamera(result);
              }
            } catch {
              // Skip this tick; the fallback below may still detect a face.
            }
          }

          // 2) Fallback only while MediaPipe is unavailable/loading.
          if (!detected && !landmarkerReady) {
            if (faceDetector) {
              try {
                const faces = await faceDetector.detect(video);
                if (faces.length > 0 && video.videoWidth > 0 && video.videoHeight > 0) {
                  const box = faces[0].boundingBox;
                  normX = (box.x + box.width * 0.5) / video.videoWidth;
                  normY = (box.y + box.height * 0.45) / video.videoHeight;
                  detected = true;
                  method = 'face-detector';
                  rawFacing = true; // face present, but gaze is unknown
                }
              } catch {
                faceDetector = null;
              }
            }

            if (!detected) {
              analysisCtx.drawImage(video, 0, 0, ANALYSIS_WIDTH, ANALYSIS_HEIGHT);
              const frame = analysisCtx.getImageData(
                0,
                0,
                ANALYSIS_WIDTH,
                ANALYSIS_HEIGHT
              ).data;
              const result = computeMotionCentroid(
                frame,
                previousFrame,
                ANALYSIS_WIDTH,
                ANALYSIS_HEIGHT
              );
              previousFrame = new Uint8ClampedArray(frame);

              if (result.detected) {
                detected = true;
                normX = result.centerX;
                normY = result.centerY;
                method = 'motion-centroid';
                // Motion alone cannot tell if the person is looking at the robot.
                rawFacing = false;
              }
            }
          }

          if (cancelled) return;

          let mappedGaze: GazePoint | undefined;
          if (detected) {
            mappedGaze = mapFramePointToGaze(normX, normY, true);
            currentGaze = smoothGaze(currentGaze, mappedGaze, 0.28);
            callbacksRef.current.onGazeUpdate(currentGaze);
          }

          callbacksRef.current.onPresenceChange?.(detected, method);
          reportFacing(detected && rawFacing, nowMs);

          const attention = updateAttentionState(attentionState, {
            nowMs,
            detected,
            position: mappedGaze,
            isBusy: callbacksRef.current.isBusy,
            dwellThresholdMs: 1200,
            cooldownMs: 9000,
          });
          attentionState = attention.nextState;

          if (attention.shouldCapture) {
            const imageBase64 = captureFrameBase64();
            if (imageBase64) {
              callbacksRef.current.onAttentionCapture(imageBase64);
            }
          }
        } finally {
          inFlight = false;
        }
      };

      const intervalId = window.setInterval(() => {
        void tick();
      }, 85);

      return () => {
        cancelled = true;
        window.clearInterval(intervalId);
        captureFrameRef.current = () => '';
        if (faceLandmarker) {
          try {
            faceLandmarker.close();
          } catch {
            // Already closed.
          }
          faceLandmarker = null;
        }
      };
    }, [stream, enabled]);

    return (
      <video
        ref={videoRef}
        muted
        playsInline
        aria-hidden="true"
        className="sr-only pointer-events-none"
      />
    );
  }
);

/**
 * A face "looks at the camera" when it is reasonably centered, close enough,
 * and the eye gaze blendshapes are near neutral.
 */
function isLookingAtCamera(result: FaceLandmarkerResult): boolean {
  const landmarks = result.faceLandmarks?.[0];
  if (!landmarks || landmarks.length < 468) return false;

  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  if (!nose || !leftCheek || !rightCheek) return false;

  const faceWidth = Math.abs(rightCheek.x - leftCheek.x);
  if (faceWidth < 0.08) return false; // too far away / too small

  const centeredX = nose.x > 0.3 && nose.x < 0.7;
  const centeredY = nose.y > 0.15 && nose.y < 0.85;
  if (!centeredX || !centeredY) return false;

  const categories = result.faceBlendshapes?.[0]?.categories ?? [];
  if (!categories.length) return true;

  const score = (name: string) =>
    categories.find((category) => category.categoryName === name)?.score ?? 0;
  const eyeAway =
    score('eyeLookInLeft') +
    score('eyeLookInRight') +
    score('eyeLookUp') +
    score('eyeLookDown');

  return eyeAway < 0.75;
}
