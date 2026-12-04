export interface Env {
  AI: Ai;
  ASSETS: Fetcher;
  DB?: D1Database;
  AUDIO_BUCKET?: R2Bucket;
  DEFAULT_ASR_MODEL?: string;
  DEFAULT_LLM_MODEL?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export type SpeechIssueCategory =
  | "intonation"
  | "stuttering"
  | "word_choice"
  | "pacing"
  | "filler";

export type IssueSeverity = "low" | "medium" | "high";

export interface TranscriptWord {
  word: string;
  punctuatedWord: string;
  start: number;
  end: number;
  confidence: number;
}

export interface ProsodyWindow {
  start: number;
  end: number;
  value: number;
}

export interface ProsodyMetrics {
  durationSec: number;
  pitchMeanHz: number | null;
  pitchStdHz: number | null;
  pitchRangeHz: number | null;
  monotoneWindows: ProsodyWindow[];
  energyVarianceDb: number | null;
  lowEnergyWindows: ProsodyWindow[];
  speakingRatio: number | null;
}

export interface FillerHit {
  word: string;
  start: number;
  end: number;
}

export interface RepetitionHit {
  phrase: string;
  start: number;
  end: number;
}

export interface PauseHit {
  start: number;
  end: number;
  durationSec: number;
  afterWord: string;
}

export interface DeterministicMetrics {
  durationSec: number;
  wordCount: number;
  wordsPerMinute: number;
  fillerCount: number;
  repetitionCount: number;
  longPauseCount: number;
  fillers: FillerHit[];
  repetitions: RepetitionHit[];
  longPauses: PauseHit[];
}

export interface SpeechIssue {
  category: SpeechIssueCategory;
  severity: IssueSeverity;
  startSec: number;
  endSec: number;
  excerpt: string;
  explanation: string;
  suggestion: string;
}

export interface SpeechScores {
  overall: number;
  fluency: number;
  intonation: number;
  wordChoice: number;
  pacing: number;
}

export interface CoachingOutput {
  scores: SpeechScores;
  summary: string;
  strengths: string[];
  issues: SpeechIssue[];
}

export interface AnalysisResponse {
  transcript: string;
  words: TranscriptWord[];
  models: {
    asr: string;
    llm: string;
  };
  metrics: DeterministicMetrics;
  prosody: ProsodyMetrics | null;
  scores: SpeechScores;
  summary: string;
  strengths: string[];
  issues: SpeechIssue[];
}

export interface ProjectClipSummaryInput {
  title: string;
  notes?: string;
  transcript: string;
  metrics: DeterministicMetrics;
  prosody: ProsodyMetrics | null;
  scores: SpeechScores;
  issues: SpeechIssue[];
}

export interface ProjectAnalysisRequest {
  projectName: string;
  projectContext?: string;
  llmModel?: string;
  clips: ProjectClipSummaryInput[];
}

export interface ProjectClipHighlight {
  clipTitle: string;
  topFix: string;
}

export interface ProjectAnalysisResponse {
  models: {
    llm: string;
  };
  scores: SpeechScores;
  summary: string;
  recurringPatterns: string[];
  transitionsFeedback: string;
  strengths: string[];
  clipHighlights: ProjectClipHighlight[];
  prioritizedActions: string[];
}
