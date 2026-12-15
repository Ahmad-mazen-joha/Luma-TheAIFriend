import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  SlidersHorizontal,
  UserRoundCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ALL_EXPRESSIONS,
  EXPRESSION_LABELS,
  FACE_STYLE_LABELS,
  type ApiMode,
  type FaceStyle,
  type RobotExpression,
  type TtsMode,
  type VoiceStatus,
} from '../types/robot';

export interface ControlDrawerProps {
  open: boolean;
  onToggleOpen: () => void;
  faceStyle: FaceStyle;
  onFaceStyleChange: (style: FaceStyle) => void;
  expression: RobotExpression;
  onExpressionChange: (expression: RobotExpression) => void;
  speaking: boolean;
  onTestSpeech: () => void;
  apiMode: ApiMode;
  onApiModeChange: (mode: ApiMode) => void;
  ttsMode: TtsMode;
  onTtsModeChange: (mode: TtsMode) => void;
  muted: boolean;
  onToggleMuted: () => void;
  cameraActive: boolean;
  cameraStream: MediaStream | null;
  cameraNotice: string | null;
  personDetected: boolean;
  onRequestCamera: () => void;
  onStopCamera: () => void;
  onSimulatePasserby: () => void;
  isObserving: boolean;
  lastNotice: string | null;
  voiceEnabled: boolean;
  voiceStatus: VoiceStatus;
  voiceDetail: string | null;
  facing: boolean;
  lastHeard: string | null;
  lastReplySource: 'deepseek' | 'simulation' | null;
  onToggleVoice: () => void;
  onSendText: (text: string) => void;
}

const VOICE_STATUS_LABELS: Record<VoiceStatus, string> = {
  off: 'Off',
  idle: 'Waiting for eye contact',
  armed: 'Listening',
  recording: 'Listening…',
  transcribing: 'Transcribing…',
  unsupported: 'Fallback mode',
  error: 'Error',
};

const FACE_STYLE_ORDER: FaceStyle[] = ['oled', 'matrix', 'cyber'];

export function ControlDrawer({
  open,
  onToggleOpen,
  faceStyle,
  onFaceStyleChange,
  expression,
  onExpressionChange,
  speaking,
  onTestSpeech,
  apiMode,
  onApiModeChange,
  ttsMode,
  onTtsModeChange,
  muted,
  onToggleMuted,
  cameraActive,
  cameraStream,
  cameraNotice,
  personDetected,
  onRequestCamera,
  onStopCamera,
  onSimulatePasserby,
  isObserving,
  lastNotice,
  voiceEnabled,
  voiceStatus,
  voiceDetail,
  facing,
  lastHeard,
  lastReplySource,
  onToggleVoice,
  onSendText,
}: ControlDrawerProps) {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [typedMessage, setTypedMessage] = useState('');

  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video) return;
    if (open && cameraActive && cameraStream) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [open, cameraActive, cameraStream]);

  return (
    <div className="fixed top-4 right-4 z-30 flex flex-col items-end">
      {/* Subtle collapsible corner trigger button */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-controls="companion-control-drawer"
        aria-label={open ? 'Hide companion controls' : 'Show companion controls'}
        className="flex items-center gap-2.5 h-10 px-3.5 rounded-xl bg-[#0d1526]/92 hover:bg-[#132038] border border-slate-700/65 text-slate-200 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 whitespace-nowrap shrink-0 cursor-pointer"
      >
        {open ? (
          <X className="w-4 h-4 text-slate-300" aria-hidden="true" />
        ) : (
          <SlidersHorizontal className="w-4 h-4 text-sky-400" aria-hidden="true" />
        )}
        <span>{open ? 'Hide' : 'Controls'}</span>
        <kbd className="hidden sm:inline-block font-mono text-[11px] text-slate-400 bg-slate-900/80 border border-slate-700/70 rounded px-1.5 py-0.5 leading-none">
          H
        </kbd>
      </button>

      {/* Collapsible sleek panel */}
      {open && (
        <aside
          id="companion-control-drawer"
          aria-label="Companion Controls"
          className="mt-2.5 w-[min(340px,calc(100vw-2rem))] max-h-[calc(100vh-5.5rem)] overflow-y-auto drawer-scroll rounded-2xl bg-[#0c1322]/96 border border-slate-800/90 p-5 shadow-2xl shadow-black/50 text-slate-100"
        >
          {/* Primary simulation action */}
          <div className="pb-4 border-b border-slate-800/80">
            <button
              type="button"
              onClick={onSimulatePasserby}
              disabled={isObserving}
              className="w-full h-11 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 whitespace-nowrap cursor-pointer"
            >
              <UserRoundCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isObserving ? 'Observing Passerby...' : 'Simulate Passerby'}</span>
            </button>
            <p className="mt-2 text-xs text-slate-400 leading-relaxed">
              Triggers gaze lock, thinking morph, <span className="font-mono text-slate-300">/api/observe</span> response, and voice playback.
            </p>
          </div>

          {/* Face Style switcher */}
          <section className="py-4 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Face Style
              </h2>
              <span className="text-xs text-slate-400">
                {FACE_STYLE_LABELS[faceStyle].title}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/70 border border-slate-800/80">
              {FACE_STYLE_ORDER.map((styleKey) => {
                const active = faceStyle === styleKey;
                const shortLabel =
                  styleKey === 'oled'
                    ? 'OLED'
                    : styleKey === 'matrix'
                      ? 'LED Matrix'
                      : 'Cyber HUD';
                return (
                  <button
                    key={styleKey}
                    type="button"
                    onClick={() => onFaceStyleChange(styleKey)}
                    aria-pressed={active}
                    className={`h-9 px-2 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Manual Expression Tester */}
          <section className="py-4 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Expressions
              </h2>
              <span className="text-xs text-slate-400">
                {speaking ? `${EXPRESSION_LABELS[expression]} · Speaking` : EXPRESSION_LABELS[expression]}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_EXPRESSIONS.map((expr) => {
                const active = expression === expr;
                return (
                  <button
                    key={expr}
                    type="button"
                    onClick={() => onExpressionChange(expr)}
                    aria-pressed={active}
                    className={`h-9 px-3 rounded-lg text-xs font-medium text-left transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/45'
                        : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800/80 border border-slate-800/80'
                    }`}
                  >
                    {EXPRESSION_LABELS[expr]}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onTestSpeech}
                aria-pressed={speaking}
                className={`h-9 px-3 rounded-lg text-xs font-medium text-left transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                  speaking
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/55'
                    : 'bg-slate-900/60 text-sky-300 hover:bg-slate-800/80 border border-slate-800/80'
                }`}
              >
                {speaking ? 'Stop Speaking' : 'Speaking'}
              </button>
            </div>
          </section>

          {/* Observation API Mode */}
          <section className="py-4 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Vision Intelligence
              </h2>
              <span className="text-xs text-slate-400">
                {apiMode === 'simulation' ? 'Demo fallback' : 'DeepSeek API'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/70 border border-slate-800/80">
              <button
                type="button"
                onClick={() => onApiModeChange('simulation')}
                aria-pressed={apiMode === 'simulation'}
                className={`h-9 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                  apiMode === 'simulation'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Simulation Mode
              </button>
              <button
                type="button"
                onClick={() => onApiModeChange('live')}
                aria-pressed={apiMode === 'live'}
                className={`h-9 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                  apiMode === 'live'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Live API
              </button>
            </div>
          </section>

          {/* Voice / TTS Adapter */}
          <section className="py-4 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Voice Output
              </h2>
              <button
                type="button"
                onClick={onToggleMuted}
                aria-label={muted ? 'Unmute voice audio' : 'Mute voice audio'}
                className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-sky-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded px-1.5 py-0.5 cursor-pointer"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                    <span>Sound On</span>
                  </>
                )}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/70 border border-slate-800/80">
              <button
                type="button"
                onClick={() => onTtsModeChange('web-speech')}
                aria-pressed={ttsMode === 'web-speech'}
                className={`h-9 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                  ttsMode === 'web-speech'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Web Speech
              </button>
              <button
                type="button"
                onClick={() => onTtsModeChange('tinyvoca')}
                aria-pressed={ttsMode === 'tinyvoca'}
                className={`h-9 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer ${
                  ttsMode === 'tinyvoca'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                TinyVoca Local
              </button>
            </div>
          </section>

          {/* Ambient Voice Input */}
          <section className="py-4 border-b border-slate-800/80">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Voice Input
              </h2>
              <span className="text-xs text-slate-400">
                {VOICE_STATUS_LABELS[voiceStatus]}
              </span>
            </div>

            <button
              type="button"
              onClick={onToggleVoice}
              className="w-full h-10 px-3.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer"
            >
              {voiceEnabled ? (
                <>
                  <MicOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  <span>Disable Microphone</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <span>Enable Microphone</span>
                </>
              )}
            </button>

            <p className="mt-2 text-xs text-slate-400 leading-relaxed">
              {facing
                ? 'Someone is looking at me — I am listening for what they say.'
                : 'I start listening only when someone looks directly at me.'}
            </p>

            {voiceDetail && (
              <p className="mt-2 text-xs text-amber-300/90 leading-relaxed">
                {voiceDetail}
              </p>
            )}

            {lastHeard && (
              <p className="mt-2 text-xs text-sky-300/90 leading-relaxed">
                Heard: {lastHeard}
              </p>
            )}

            {lastReplySource && (
              <p className="mt-1 text-[11px] text-slate-500">
                Last reply: {lastReplySource === 'deepseek' ? 'DeepSeek (Live)' : 'Simulation'}
              </p>
            )}

            <form
              className="mt-3 flex gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                const text = typedMessage.trim();
                if (!text) return;
                onSendText(text);
                setTypedMessage('');
              }}
            >
              <input
                value={typedMessage}
                onChange={(event) => setTypedMessage(event.target.value)}
                placeholder="Type to test DeepSeek…"
                aria-label="Type a message to Luma"
                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer"
              >
                Send
              </button>
            </form>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Typing bypasses the microphone and tests the DeepSeek prompt directly.
            </p>
          </section>

          {/* Webcam Vision Tracking */}
          <section className="pt-4">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
                Camera Eye Tracking
              </h2>
              <span className="text-xs text-slate-400">
                {cameraActive
                  ? personDetected
                    ? 'Subject tracked'
                    : 'Scanning room'
                  : 'Pointer mode'}
              </span>
            </div>

            <button
              type="button"
              onClick={cameraActive ? onStopCamera : onRequestCamera}
              className="w-full h-10 px-3.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer"
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  <span>Disable Camera</span>
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <span>Enable Camera</span>
                </>
              )}
            </button>

            {cameraActive && cameraStream && (
              <div className="mt-3 overflow-hidden rounded-xl border border-slate-800 bg-slate-950 aspect-[4/3]">
                <video
                  ref={previewVideoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover -scale-x-100"
                />
              </div>
            )}

            {cameraNotice && (
              <p className="mt-2.5 text-xs text-amber-300/90 leading-relaxed">
                {cameraNotice}
              </p>
            )}

            {lastNotice && (
              <p className="mt-2.5 text-xs text-sky-300/90 leading-relaxed">
                {lastNotice}
              </p>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}
