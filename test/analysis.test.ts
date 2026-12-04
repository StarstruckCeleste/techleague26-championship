import { describe, expect, it } from "vitest";
import {
  arrayBufferToBase64,
  computeDeterministicMetrics,
  normalizeAsrOutput,
  parseAndMergeCoaching
} from "../src/analysis";

describe("normalizeAsrOutput", () => {
  it("normalizes Deepgram Nova-3 responses with word timestamps", () => {
    const raw = {
      results: {
        channels: [
          {
            alternatives: [
              {
                transcript: "Um hello everyone, I I want to show our demo.",
                words: [
                  { word: "um", punctuated_word: "Um", start: 0.1, end: 0.35, confidence: 0.94 },
                  { word: "hello", punctuated_word: "hello", start: 0.4, end: 0.7, confidence: 0.99 },
                  { word: "everyone", punctuated_word: "everyone,", start: 0.72, end: 1.1, confidence: 0.98 },
                  { word: "i", punctuated_word: "I", start: 1.15, end: 1.25, confidence: 0.95 },
                  { word: "i", punctuated_word: "I", start: 1.3, end: 1.4, confidence: 0.93 },
                  { word: "want", punctuated_word: "want", start: 1.42, end: 1.65, confidence: 0.99 }
                ]
              }
            ]
          }
        ]
      }
    };

    const normalized = normalizeAsrOutput(raw);
    expect(normalized.transcript).toContain("Um hello everyone");
    expect(normalized.words).toHaveLength(6);
    expect(normalized.words[2].punctuatedWord).toBe("everyone,");
  });

  it("normalizes Whisper segment outputs into approximate timed words", () => {
    const raw = {
      text: "Welcome to our presentation.",
      segments: [{ start: 0, end: 2.0, text: "Welcome to our presentation." }]
    };

    const normalized = normalizeAsrOutput(raw);
    expect(normalized.transcript).toBe("Welcome to our presentation.");
    expect(normalized.words).toHaveLength(4);
    expect(normalized.words[0].start).toBe(0);
    expect(normalized.words[3].end).toBe(2);
  });
});

describe("computeDeterministicMetrics", () => {
  it("detects vocal fillers, immediate stutters, and mid-sentence pauses", () => {
    const words = [
      { word: "um", punctuatedWord: "Um", start: 0.0, end: 0.3, confidence: 0.9 },
      { word: "we", punctuatedWord: "we", start: 0.35, end: 0.5, confidence: 0.98 },
      { word: "we", punctuatedWord: "we", start: 0.55, end: 0.7, confidence: 0.97 },
      { word: "built", punctuatedWord: "built", start: 1.6, end: 1.9, confidence: 0.99 },
      { word: "this", punctuatedWord: "this.", start: 1.95, end: 2.2, confidence: 0.99 }
    ];

    const metrics = computeDeterministicMetrics(words);
    expect(metrics.fillerCount).toBe(1);
    expect(metrics.repetitionCount).toBe(1);
    expect(metrics.longPauseCount).toBe(1);
    expect(metrics.repetitions[0].phrase).toBe("we we");
    expect(metrics.longPauses[0].durationSec).toBe(0.9);
  });
});

describe("parseAndMergeCoaching", () => {
  it("merges LLM JSON feedback with deterministic stutters and monotone windows", () => {
    const metrics = computeDeterministicMetrics([
      { word: "the", punctuatedWord: "the", start: 0.2, end: 0.35, confidence: 0.9 },
      { word: "the", punctuatedWord: "the", start: 0.4, end: 0.55, confidence: 0.9 }
    ]);

    const prosody = {
      durationSec: 12,
      pitchMeanHz: 140,
      pitchStdHz: 9.2,
      pitchRangeHz: 25,
      monotoneWindows: [{ start: 4.0, end: 6.5, value: 7.4 }],
      energyVarianceDb: 3.1,
      lowEnergyWindows: [],
      speakingRatio: 0.75
    };

    const rawLlm = {
      response: JSON.stringify({
        scores: {
          overall: 74,
          fluency: 68,
          intonation: 65,
          wordChoice: 82,
          pacing: 80
        },
        summary: "Clear core message with a few stumbles and flat pitch mid-clip.",
        strengths: ["Strong opening hook"],
        issues: [
          {
            category: "word_choice",
            severity: "low",
            startSec: 8.0,
            endSec: 9.5,
            excerpt: "sort of kind of useful",
            explanation: "Hedging language weakens conviction.",
            suggestion: "Say 'directly reduces onboarding time by 40%'."
          }
        ]
      })
    };

    const merged = parseAndMergeCoaching(rawLlm, metrics, prosody);
    expect(merged.scores.overall).toBe(74);
    expect(merged.issues.map((i) => i.category)).toEqual([
      "stuttering",
      "intonation",
      "word_choice"
    ]);
  });

  it("falls back to heuristic scores if LLM emits all-zero placeholders", () => {
    const metrics = computeDeterministicMetrics([
      { word: "hello", punctuatedWord: "Hello", start: 0.0, end: 0.4, confidence: 0.99 },
      { word: "world", punctuatedWord: "world.", start: 0.5, end: 0.9, confidence: 0.99 }
    ]);
    const merged = parseAndMergeCoaching(
      {
        response: {
          scores: { overall: 0, fluency: 0, intonation: 0, wordChoice: 0, pacing: 0 },
          summary: "Short sample.",
          strengths: [],
          issues: []
        }
      },
      metrics,
      null
    );
    expect(merged.scores.overall).toBeGreaterThan(0);
    expect(merged.scores.fluency).toBeGreaterThan(0);
  });
});

describe("arrayBufferToBase64", () => {
  it("encodes binary buffers cleanly", () => {
    const bytes = new Uint8Array([72, 101, 108, 108, 111]).buffer;
    expect(arrayBufferToBase64(bytes)).toBe("SGVsbG8=");
  });
});
