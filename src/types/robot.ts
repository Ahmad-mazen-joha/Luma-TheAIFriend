export type RobotExpression =
  | 'neutral'
  | 'curious'
  | 'happy'
  | 'surprised'
  | 'thinking'
  | 'excited'
  | 'sleepy';

export type FaceStyle = 'oled' | 'matrix' | 'cyber';

export type ApiMode = 'simulation' | 'live';

export type TtsMode = 'web-speech' | 'tinyvoca';

export type VoiceStatus =
  | 'off'
  | 'idle'
  | 'armed'
  | 'recording'
  | 'transcribing'
  | 'unsupported'
  | 'error';

export interface GazePoint {
  /** Normalized horizontal gaze target in [-1, 1] (-1 = left, +1 = right) */
  x: number;
  /** Normalized vertical gaze target in [-1, 1] (-1 = up, +1 = down) */
  y: number;
}

export interface ObservationHistoryItem {
  role: 'assistant' | 'user';
  content: string;
  expression?: RobotExpression;
  timestamp: number;
}

export interface ObserveRequestPayload {
  imageBase64?: string;
  /** Text the person spoke, transcribed by browser speech recognition. */
  transcript?: string;
  history: ObservationHistoryItem[];
  mode?: ApiMode;
}

export interface ObserveResponsePayload {
  speech: string;
  expression: RobotExpression;
  source: 'deepseek' | 'simulation';
  notice?: string;
}

export const ALL_EXPRESSIONS: readonly RobotExpression[] = [
  'neutral',
  'curious',
  'happy',
  'surprised',
  'thinking',
  'excited',
  'sleepy',
] as const;

export const EXPRESSION_LABELS: Record<RobotExpression, string> = {
  neutral: 'Neutral',
  curious: 'Curious',
  happy: 'Happy',
  surprised: 'Surprised',
  thinking: 'Thinking',
  excited: 'Excited',
  sleepy: 'Sleepy',
};

export const FACE_STYLE_LABELS: Record<FaceStyle, { title: string; subtitle: string }> = {
  oled: {
    title: 'Sleek OLED',
    subtitle: 'Glowing orbs & fluid bezier curves',
  },
  matrix: {
    title: 'Retro LED Matrix',
    subtitle: 'Circular pixel-grid & phosphor glow',
  },
  cyber: {
    title: 'Cyber Glass',
    subtitle: 'Concentric HUD rings & waveform mouth',
  },
};
