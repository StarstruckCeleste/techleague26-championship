import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

function createTextPdf(text: string): File {
  const escapedText = text.replace(/[\\()]/g, "\\$&");
  const content = escapedText
    ? `BT /F1 18 Tf 72 720 Td (${escapedText}) Tj ET`
    : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  ];

  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(new TextEncoder().encode(document).length);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = new TextEncoder().encode(document).length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new File([document], "script.pdf", { type: "application/pdf" });
}

function createMockEnv(): Env {
  return {
    DEFAULT_ASR_MODEL: "@cf/deepgram/nova-3",
    DEFAULT_LLM_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    ASSETS: {
      fetch: async () => new Response("Not found", { status: 404 })
    } as unknown as Fetcher,
    AI: {
      run: async (model: string) => {
        if (model === "@cf/deepgram/nova-3") {
          return {
            results: {
              channels: [
                {
                  alternatives: [
                    {
                      transcript: "Um hello world, I I think this is basically great.",
                      words: [
                        { word: "um", punctuated_word: "Um", start: 0.1, end: 0.3, confidence: 0.9 },
                        { word: "hello", punctuated_word: "hello", start: 0.35, end: 0.6, confidence: 0.99 },
                        { word: "world", punctuated_word: "world,", start: 0.62, end: 0.9, confidence: 0.99 },
                        { word: "i", punctuated_word: "I", start: 1.0, end: 1.1, confidence: 0.95 },
                        { word: "i", punctuated_word: "I", start: 1.15, end: 1.25, confidence: 0.95 },
                        { word: "think", punctuated_word: "think", start: 1.3, end: 1.5, confidence: 0.98 },
                        { word: "this", punctuated_word: "this", start: 1.55, end: 1.7, confidence: 0.98 },
                        { word: "is", punctuated_word: "is", start: 1.72, end: 1.85, confidence: 0.98 },
                        { word: "basically", punctuated_word: "basically", start: 1.9, end: 2.3, confidence: 0.97 },
                        { word: "great", punctuated_word: "great.", start: 2.35, end: 2.7, confidence: 0.99 }
                      ]
                    }
                  ]
                }
              ]
            }
          };
        }

        return {
          response: {
            scores: {
              overall: 76,
              fluency: 66,
              intonation: 78,
              wordChoice: 74,
              pacing: 86
            },
            summary: "Good energy, reduce fillers and tighten phrasing.",
            strengths: ["Good speaking pace"],
            issues: [
              {
                category: "word_choice",
                severity: "medium",
                startSec: 1.5,
                endSec: 2.7,
                excerpt: "I think this is basically great.",
                explanation: "Filler adverb 'basically' and hedging 'I think' soften impact.",
                suggestion: "State directly: 'This solves the core bottleneck.'"
              }
            ]
          }
        };
      }
    } as unknown as Ai
  };
}

describe("Worker API routes", () => {
  it("returns health and model catalog", async () => {
    const env = createMockEnv();

    const healthRes = await worker.fetch(
      new Request("https://example.com/api/health"),
      env
    );
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean };
    expect(health.ok).toBe(true);

    const modelsRes = await worker.fetch(
      new Request("https://example.com/api/models"),
      env
    );
    expect(modelsRes.status).toBe(200);
    const models = (await modelsRes.json()) as { asr: unknown[]; llm: unknown[] };
    expect(models.asr.length).toBeGreaterThanOrEqual(2);
    expect(models.llm.length).toBeGreaterThanOrEqual(3);
  });

  it("analyzes uploaded audio via Workers AI binding", async () => {
    const env = createMockEnv();
    const form = new FormData();
    form.append(
      "audio",
      new File([new Uint8Array([1, 2, 3, 4])], "clip.webm", { type: "audio/webm" })
    );
    form.append("context", "Demo pitch");

    const res = await worker.fetch(
      new Request("https://example.com/api/analyze", {
        method: "POST",
        body: form
      }),
      env
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      metrics: { fillerCount: number; repetitionCount: number };
      issues: Array<{ category: string }>;
    };
    expect(body.metrics.fillerCount).toBe(1);
    expect(body.metrics.repetitionCount).toBe(1);
    expect(body.issues.some((i) => i.category === "word_choice")).toBe(true);
    expect(body.issues.some((i) => i.category === "stuttering")).toBe(true);
  });

  it("streams audio with a content type to both transcription models", async () => {
    for (const model of [
      "@cf/deepgram/nova-3",
      "@cf/openai/whisper-large-v3-turbo"
    ]) {
      const env = createMockEnv();
      const capturedInputs: Array<Record<string, unknown>> = [];
      const originalRun = env.AI.run.bind(env.AI);
      env.AI = {
        run: async (calledModel: string, input: Record<string, unknown>) => {
          if (calledModel === model) {
            capturedInputs.push(input);
            if (calledModel === "@cf/openai/whisper-large-v3-turbo") {
              return { text: "Hello there." };
            }
          }
          return originalRun(calledModel as keyof AiModels, input as never);
        }
      } as unknown as Ai;

      const form = new FormData();
      form.append("asrModel", model);
      form.append(
        "audio",
        new File([new Uint8Array([1, 2, 3, 4])], "clip.webm", {
          type: "audio/webm"
        })
      );
      const res = await worker.fetch(
        new Request("https://example.com/api/analyze", {
          method: "POST",
          body: form
        }),
        env
      );

      expect(res.status).toBe(200);
      expect(capturedInputs).toHaveLength(1);
      const audio = capturedInputs[0].audio as {
        body: ReadableStream<Uint8Array>;
        contentType: string;
      };
      expect(audio.body).toBeInstanceOf(ReadableStream);
      expect(
        Array.from(new Uint8Array(await new Response(audio.body).arrayBuffer()))
      ).toEqual([1, 2, 3, 4]);
      expect(audio.contentType).toBe("audio/webm");
    }
  });

  it("extracts uploaded PDF scripts and includes them in speech analysis context", async () => {
    const env = createMockEnv();
    const calls: Array<{ model: string; input: unknown }> = [];
    const originalRun = env.AI.run.bind(env.AI);
    env.AI = {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input });
        return originalRun(model as keyof AiModels, input as never);
      }
    } as unknown as Ai;

    const form = new FormData();
    form.append(
      "audio",
      new File([new Uint8Array([1, 2, 3, 4])], "clip.webm", { type: "audio/webm" })
    );
    form.append(
      "projectScriptPdf",
      createTextPdf("Our product helps teams communicate clearly.")
    );

    const res = await worker.fetch(
      new Request("https://example.com/api/analyze", {
        method: "POST",
        body: form
      }),
      env
    );

    expect(res.status).toBe(200);
    const coachingCall = calls.find(
      (call) => call.model === "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    );
    expect(JSON.stringify(coachingCall?.input)).toContain(
      "Our product helps teams communicate clearly."
    );
    expect(
      calls.some((call) => call.model === "@cf/google/gemma-4-26b-a4b-it")
    ).toBe(false);
  });

  it("rejects empty or missing audio uploads", async () => {
    const env = createMockEnv();
    const form = new FormData();
    const res = await worker.fetch(
      new Request("https://example.com/api/analyze", {
        method: "POST",
        body: form
      }),
      env
    );
    expect(res.status).toBe(400);
  });

  it("synthesizes project-wide coaching across grouped clips", async () => {
    const env = createMockEnv();
    env.AI = {
      run: async () => ({
        response: {
          scores: {
            overall: 81,
            fluency: 78,
            intonation: 80,
            wordChoice: 84,
            pacing: 82
          },
          summary: "Strong narrative arc across the two clips with minor filler habits.",
          recurringPatterns: ["Opens sections with 'um'"],
          transitionsFeedback: "Smooth bridge from problem statement to demo.",
          strengths: ["Clear problem framing"],
          clipHighlights: [
            { clipTitle: "Part 1: Hook", topFix: "Drop the opening 'um'." }
          ],
          prioritizedActions: ["Practice silent 0.5s openings"]
        }
      })
    } as unknown as Ai;

    const res = await worker.fetch(
      new Request("https://example.com/api/analyze-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectName: "Seed Pitch",
          projectContext: "3-minute investor demo",
          clips: [
            {
              title: "Part 1: Hook",
              transcript: "Um welcome everyone to our demo.",
              metrics: {
                durationSec: 3.2,
                wordCount: 6,
                wordsPerMinute: 112,
                fillerCount: 1,
                repetitionCount: 0,
                longPauseCount: 0,
                fillers: [],
                repetitions: [],
                longPauses: []
              },
              prosody: null,
              scores: { overall: 78, fluency: 75, intonation: 78, wordChoice: 80, pacing: 79 },
              issues: []
            }
          ]
        })
      }),
      env
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      scores: { overall: number };
      recurringPatterns: string[];
      clipHighlights: Array<{ clipTitle: string; topFix: string }>;
    };
    expect(body.scores.overall).toBe(81);
    expect(body.recurringPatterns).toHaveLength(1);
    expect(body.clipHighlights[0].clipTitle).toBe("Part 1: Hook");
  });
});
