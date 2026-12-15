'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Sparkles } from 'lucide-react';
import { ControlDrawer } from './components/ControlDrawer';
import { RobotFace } from './components/RobotFace';
import { VisionTracker, type VisionTrackerHandle } from './components/VisionTracker';
import { VoiceInput, type VoiceInputHandle } from './components/VoiceInput';
import { robotTts } from './lib/tts';
import type {
  ApiMode,
  FaceStyle,
  GazePoint,
  ObservationHistoryItem,
  ObserveResponsePayload,
  RobotExpression,
  TtsMode,
  VoiceStatus,
} from './types/robot';

const SAMPLE_SPEECH_LINES: Record<RobotExpression, string> = {
  neutral: 'Systems calm and focused. Move your cursor or turn on the camera to make eye contact.',
  curious: 'Ooh, that caught my attention. What are we looking at together?',
  happy: 'It is genuinely great to have you here with me today!',
  surprised: 'Whoa! That was unexpected—my cyan glow just spiked!',
  thinking: 'Give me a second to connect the dots... yes, that actually makes a lot of sense.',
  excited: 'Yes! I love this energy—let us build something unforgettable!',
  sleepy: 'Just resting my eyelids for a moment... still listening though.',
};

function createSyntheticPasserbyFrame(): string {
  // Compact 640x480 synthetic JPEG frame for Simulation Mode passerby tests
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 640, 480);
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(320, 210, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(320, 390, 128, 92, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  return canvas.toDataURL('image/jpeg', 0.65);
}

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [isAwake, setIsAwake] = useState<boolean>(autostart);
  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [faceStyle, setFaceStyle] = useState<FaceStyle>('oled');
  const [expression, setExpression] = useState<RobotExpression>('neutral');
  const [gaze, setGaze] = useState<GazePoint>({ x: 0, y: 0 });

  const [apiMode, setApiMode] = useState<ApiMode>('live');
  const [ttsMode, setTtsMode] = useState<TtsMode>('tinyvoca');
  const [muted, setMuted] = useState<boolean>(false);

  const [speaking, setSpeaking] = useState<boolean>(false);
  const [subtitle, setSubtitle] = useState<string>('');
  const [isObserving, setIsObserving] = useState<boolean>(false);
  const [lastNotice, setLastNotice] = useState<string | null>(null);

  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [personDetected, setPersonDetected] = useState<boolean>(false);

  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [facing, setFacing] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('off');
  const [voiceDetail, setVoiceDetail] = useState<string | null>(null);
  const [lastHeard, setLastHeard] = useState<string | null>(null);
  const [lastReplySource, setLastReplySource] = useState<'deepseek' | 'simulation' | null>(null);

  const historyRef = useRef<ObservationHistoryItem[]>([]);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observingRef = useRef<boolean>(false);
  const speakingRef = useRef<boolean>(false);
  const visionRef = useRef<VisionTrackerHandle>(null);
  const voiceRef = useRef<VoiceInputHandle>(null);

  useEffect(() => {
    speakingRef.current = speaking;
  }, [speaking]);

  // Clean up media tracks, timers, and speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      robotTts.stop();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (cameraStream) {
        for (const track of cameraStream.getTracks()) {
          track.stop();
        }
      }
    };
  }, [cameraStream]);

  // Preload the Arabic TTS model when the user selects it, so the first reply
  // is not delayed by the ~21 MB download + ONNX session compile.
  useEffect(() => {
    if (ttsMode !== 'tinyvoca') return;
    let cancelled = false;
    void import('./lib/tinyvoca/client')
      .then(({ initTinyVoca }) => initTinyVoca())
      .catch(() => {
        if (!cancelled) {
          setLastNotice('TinyVoca voice model could not be loaded — using Web Speech.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ttsMode]);

  // Global keyboard shortcut: H toggles collapsible corner controls
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'h' || event.key === 'H') {
        event.preventDefault();
        setControlsOpen((prev) => !prev);
      } else if (event.key === 'Escape' && controlsOpen) {
        setControlsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [controlsOpen]);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const speakLine = useCallback(
    (text: string, settleAfterSpeech = true) => {
      clearSettleTimer();
      setSubtitle(text);
      void robotTts.speak({
        text,
        mode: ttsMode,
        muted,
        onStart: () => {
          setSpeaking(true);
        },
        onModeNotice: (notice) => {
          setLastNotice(notice);
        },
        onEnd: () => {
          setSpeaking(false);
          if (settleAfterSpeech) {
            settleTimerRef.current = setTimeout(() => {
              setSubtitle('');
              setExpression('neutral');
            }, 2200);
          } else {
            settleTimerRef.current = setTimeout(() => {
              setSubtitle('');
            }, 900);
          }
        },
      });
    },
    [clearSettleTimer, muted, ttsMode]
  );

  const runObservation = useCallback(
    async (imageBase64?: string, transcript?: string) => {
      if (observingRef.current) return;
      observingRef.current = true;
      clearSettleTimer();
      robotTts.stop();
      setSpeaking(false);
      setSubtitle('');
      setIsObserving(true);
      setLastNotice(null);
      setExpression('thinking');

      try {
        const response = await fetch('/api/observe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            transcript,
            history: historyRef.current.slice(-6),
            mode: apiMode,
          }),
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = (await response.json()) as ObserveResponsePayload;
        setLastReplySource(data.source);
        console.info('[observe] reply', {
          transcript: transcript ?? null,
          source: data.source,
          expression: data.expression,
        });

        // If we heard the person but the reply is canned, make it obvious why.
        let notice = data.notice ?? null;
        if (transcript && data.source === 'simulation') {
          notice = notice
            ? `${notice} Switch to Live API for replies based on what you said.`
            : 'Heard you, but Vision Intelligence is in Simulation mode — switch to Live API for relevant replies.';
        }
        setLastNotice(notice);

        const nextHistory = [...historyRef.current.slice(-10)];
        if (transcript) {
          nextHistory.push({
            role: 'user',
            content: transcript,
            timestamp: Date.now(),
          });
        }
        nextHistory.push({
          role: 'assistant',
          content: data.speech,
          expression: data.expression,
          timestamp: Date.now(),
        });
        historyRef.current = nextHistory;

        setExpression(data.expression);
        speakLine(data.speech, true);
      } catch {
        setLastNotice('Observation request failed. Please try again.');
        setExpression('curious');
        speakLine('Hmm, my observation link blinked for a second—mind trying that again?', true);
      } finally {
        observingRef.current = false;
        setIsObserving(false);
      }
    },
    [apiMode, clearSettleTimer, speakLine]
  );

  const handleRequestCamera = useCallback(async () => {
    setCameraNotice(null);
    setIsAwake(true);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraNotice('Camera API unavailable in this browser — using pointer eye tracking.');
      setExpression('curious');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: 640,
          height: 480,
          facingMode: 'user',
        },
      });
      setCameraStream(stream);
      setCameraActive(true);
      setExpression('happy');
      speakLine('Good to see you! My vision sensors are awake and tracking.', true);
    } catch {
      setCameraActive(false);
      setCameraNotice(
        'Camera permission was unavailable or dismissed — pointer tracking and Simulation Mode remain active.'
      );
      setExpression('curious');
    }
  }, [speakLine]);

  const handleStopCamera = useCallback(() => {
    if (cameraStream) {
      for (const track of cameraStream.getTracks()) {
        track.stop();
      }
    }
    setCameraStream(null);
    setCameraActive(false);
    setPersonDetected(false);
  }, [cameraStream]);

  const handleSimulatePasserby = useCallback(() => {
    setIsAwake(true);
    // Simulate a passerby entering from slightly off-center, drawing eye contact
    const randomX = (Math.random() - 0.5) * 0.85;
    const randomY = (Math.random() - 0.5) * 0.35;
    setGaze({ x: randomX, y: randomY });

    const frame = createSyntheticPasserbyFrame();
    void runObservation(frame);
  }, [runObservation]);

  const handleManualExpression = useCallback(
    (nextExpression: RobotExpression) => {
      clearSettleTimer();
      setExpression(nextExpression);
    },
    [clearSettleTimer]
  );

  const handleTestSpeech = useCallback(() => {
    if (speakingRef.current) {
      robotTts.stop();
      setSpeaking(false);
      setSubtitle('');
      return;
    }
    speakLine(SAMPLE_SPEECH_LINES[expression], false);
  }, [expression, speakLine]);

  const handlePointerGaze = useCallback(
    (point: GazePoint) => {
      if (!cameraActive) {
        setGaze(point);
      }
    },
    [cameraActive]
  );

  const getSpeechAmplitude = useCallback((nowMs: number) => {
    return robotTts.getAmplitude(nowMs);
  }, []);

  // The microphone is actively listening. While this is true the camera dwell
  // loop must NOT also fire a passerby observation, or it would set
  // isObserving=true and abort the speech clip mid-utterance.
  const voiceArmed =
    voiceEnabled && cameraActive && facing && !speaking && !isObserving;

  const handleToggleVoice = useCallback(() => {
    // Create/resume the AudioContext inside the click gesture so the VAD can run.
    voiceRef.current?.prime();
    setVoiceEnabled((prev) => {
      const next = !prev;
      console.info('[voice] microphone toggled ->', next);
      if (!next) {
        setVoiceDetail(null);
      }
      return next;
    });
  }, []);

  const handleSendText = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      console.info('[voice] typed transcript:', cleaned);
      setLastHeard(cleaned);
      void runObservation(undefined, cleaned);
    },
    [runObservation]
  );

  // A short spoken utterance becomes a full observation: capture the current
  // frame, attach the transcript, and let DeepSeek reply.
  const handleSpeechTranscript = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      console.info('[voice] transcript:', cleaned);
      setLastHeard(cleaned);
      const frame = visionRef.current?.captureFrame();
      void runObservation(frame || undefined, cleaned);
    },
    [runObservation]
  );

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#070b14]"
      data-awake={isAwake ? 'true' : 'false'}
      data-observing={isObserving ? 'true' : 'false'}
    >
      {/* Full-screen spring-interpolated animated robot face */}
      <RobotFace
        expression={expression}
        style={faceStyle}
        gaze={gaze}
        speaking={speaking}
        getSpeechAmplitude={getSpeechAmplitude}
        onPointerGaze={handlePointerGaze}
      />

      {/* Headless webcam computer vision & attention loop */}
      <VisionTracker
        ref={visionRef}
        stream={cameraStream}
        enabled={cameraActive && isAwake}
        isBusy={isObserving || speaking || voiceArmed}
        onGazeUpdate={setGaze}
        onPresenceChange={(present) => setPersonDetected(present)}
        onFacingChange={setFacing}
        onAttentionCapture={(imageBase64) => {
          console.info('[VisionTracker] passerby capture (no transcript)');
          void runObservation(imageBase64);
        }}
      />

      {/* Ambient voice: armed only while a face looks at the robot. */}
      <VoiceInput
        ref={voiceRef}
        enabled={voiceEnabled}
        armed={voiceArmed}
        onStatusChange={(status, detail) => {
          setVoiceStatus(status);
          setVoiceDetail(detail ?? null);
        }}
        onTranscript={handleSpeechTranscript}
      />

      {/* Explicit camera permission wake-up overlay on initial load */}
      {!isAwake && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wake-up-heading"
          className="fixed inset-x-0 bottom-0 z-20 flex flex-col items-center justify-end pt-16 pb-12 sm:pb-16 px-6 bg-gradient-to-t from-[#070b14] via-[#070b14]/88 to-transparent"
        >
          <div className="max-w-md w-full flex flex-col items-center text-center">
            <h1
              id="wake-up-heading"
              className="text-lg sm:text-xl font-semibold tracking-tight text-slate-100 text-balance"
            >
              Luma is resting in standby
            </h1>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Enable your webcam for real-time eye contact and passerby reactions, or explore immediately in simulation mode.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => void handleRequestCamera()}
                className="w-full sm:w-auto h-12 px-6 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-sky-500/20 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Wake Up Robot (Enable Camera)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAwake(true);
                  setExpression('curious');
                }}
                className="w-full sm:w-auto h-12 px-5 rounded-xl bg-[#0e172a]/90 hover:bg-[#16233d] border border-slate-700/80 text-slate-200 font-medium text-sm flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <span>Start Simulation</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimalist translucent subtitle pill near bottom while speaking */}
      {subtitle && (
        <div
          role="status"
          aria-live="polite"
          data-testid="robot-subtitle"
          className="fixed bottom-8 left-1/2 -translate-x-1/2 z-20 max-w-[min(680px,calc(100vw-2.5rem))] px-6 py-3.5 rounded-full bg-[#0d1629]/90 border border-sky-400/30 shadow-xl shadow-black/45 transition-opacity duration-200"
        >
          <p className="text-center text-sm sm:text-base font-medium text-slate-100 leading-snug">
            {subtitle}
          </p>
        </div>
      )}

      {/* Subtle collapsible corner controls (also toggled with H key) */}
      <ControlDrawer
        open={controlsOpen}
        onToggleOpen={() => setControlsOpen((prev) => !prev)}
        faceStyle={faceStyle}
        onFaceStyleChange={setFaceStyle}
        expression={expression}
        onExpressionChange={handleManualExpression}
        speaking={speaking}
        onTestSpeech={handleTestSpeech}
        apiMode={apiMode}
        onApiModeChange={setApiMode}
        ttsMode={ttsMode}
        onTtsModeChange={setTtsMode}
        muted={muted}
        onToggleMuted={() => setMuted((prev) => !prev)}
        cameraActive={cameraActive}
        cameraStream={cameraStream}
        cameraNotice={cameraNotice}
        personDetected={personDetected}
        onRequestCamera={() => void handleRequestCamera()}
        onStopCamera={handleStopCamera}
        onSimulatePasserby={handleSimulatePasserby}
        isObserving={isObserving}
        lastNotice={lastNotice}
        voiceEnabled={voiceEnabled}
        voiceStatus={voiceStatus}
        voiceDetail={voiceDetail}
        facing={facing}
        lastHeard={lastHeard}
        lastReplySource={lastReplySource}
        onToggleVoice={handleToggleVoice}
        onSendText={handleSendText}
      />
    </main>
  );
}
