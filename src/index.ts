import {
  ANALYSIS_JSON_SCHEMA,
  PROJECT_ANALYSIS_JSON_SCHEMA,
  arrayBufferToBase64,
  buildCoachingMessages,
  buildProjectCoachingMessages,
  buildTimestampedTranscript,
  computeDeterministicMetrics,
  normalizeAsrOutput,
  parseAndMergeCoaching,
  parseProjectCoaching
} from "./analysis";
import { ASR_MODELS, LLM_MODELS, resolveAllowedModel } from "./models";
import { extractScriptFromPdf, validateScriptPdf } from "./pdf";
import { handleAccountRoutes } from "./routes-account";
import type {
  AnalysisResponse,
  Env,
  ProjectAnalysisRequest,
  ProsodyMetrics,
  TranscriptWord
} from "./types";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB

function parseProsody(raw: unknown): ProsodyMetrics | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as ProsodyMetrics;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") {
    return raw as ProsodyMetrics;
  }
  return null;
}

async function transcribeWithWorkersAi(
  env: Env,
  asrModel: string,
  audioBuffer: ArrayBuffer,
  contentType: string
): Promise<{ transcript: string; words: TranscriptWord[] }> {
  if (asrModel === "@cf/deepgram/nova-3") {
    const raw = await env.AI.run("@cf/deepgram/nova-3" as keyof AiModels, {
      audio: {
        body: audioBuffer,
        contentType: contentType || "audio/webm"
      },
      smart_format: true,
      punctuate: true,
      filler_words: true,
      utterances: true
    } as never);
    return normalizeAsrOutput(raw);
  }

  // @cf/openai/whisper-large-v3-turbo (or other Whisper variants)
  const base64Audio = arrayBufferToBase64(audioBuffer);
  const raw = await env.AI.run(asrModel as keyof AiModels, {
    audio: base64Audio,
    task: "transcribe",
    vad_filter: true
  } as never);
  return normalizeAsrOutput(raw);
}

async function generateCoaching(
  env: Env,
  llmModel: string,
  messages: Array<{ role: "system" | "user"; content: string }>,
  schema: Record<string, unknown> = ANALYSIS_JSON_SCHEMA
): Promise<unknown> {
  try {
    return await env.AI.run(llmModel as keyof AiModels, {
      messages,
      temperature: 0.2,
      max_tokens: 2048,
      response_format: {
        type: "json_schema",
        json_schema: schema
      }
    } as never);
  } catch {
    // Fallback without strict json_schema if a selected model rejects schema mode
    return await env.AI.run(llmModel as keyof AiModels, {
      messages,
      temperature: 0.2,
      max_tokens: 2048
    } as never);
  }
}

async function handleAnalyze(request: Request, env: Env): Promise<Response> {
  const defaultAsr = env.DEFAULT_ASR_MODEL || ASR_MODELS[0].id;
  const defaultLlm = env.DEFAULT_LLM_MODEL || LLM_MODELS[0].id;

  const contentType = request.headers.get("content-type") || "";
  let asrModel = defaultAsr;
  let llmModel = defaultLlm;
  let context = "";
  let prosody: ProsodyMetrics | null = null;
  let transcript = "";
  let words: TranscriptWord[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const audioEntry = form.get("audio");
    asrModel = resolveAllowedModel(
      form.get("asrModel")?.toString(),
      defaultAsr,
      ASR_MODELS
    );
    llmModel = resolveAllowedModel(
      form.get("llmModel")?.toString(),
      defaultLlm,
      LLM_MODELS
    );
    context = form.get("context")?.toString().trim() ?? "";
    prosody = parseProsody(form.get("prosody"));

    if (!(audioEntry instanceof File)) {
      return Response.json(
        { error: "Missing 'audio' file in multipart form data." },
        { status: 400 }
      );
    }

    if (audioEntry.size === 0) {
      return Response.json(
        { error: "Uploaded audio clip is empty." },
        { status: 400 }
      );
    }

    if (audioEntry.size > MAX_AUDIO_BYTES) {
      return Response.json(
        { error: "Audio clip exceeds the 25 MB limit." },
        { status: 413 }
      );
    }

    const pdfInputs: Array<{ file: File; label: string }> = [];
    for (const [field, label] of [
      ["projectScriptPdf", "project script"],
      ["clipScriptPdf", "clip script"]
    ]) {
      const entry = form.get(field);
      if (entry === null) continue;
      if (!(entry instanceof File)) {
        return Response.json(
          { error: `${label} must be uploaded as a PDF file.` },
          { status: 400 }
        );
      }
      const validationError = await validateScriptPdf(entry);
      if (validationError) {
        return Response.json({ error: validationError }, { status: 400 });
      }
      pdfInputs.push({ file: entry, label });
    }

    const buffer = await audioEntry.arrayBuffer();
    const [asrResult, extractedScripts] = await Promise.all([
      transcribeWithWorkersAi(env, asrModel, buffer, audioEntry.type || "audio/webm"),
      Promise.all(
        pdfInputs.map(({ file, label }) => extractScriptFromPdf(env, file, label))
      )
    ]);
    context = [
      context,
      ...extractedScripts.map(
        (script, index) => `${pdfInputs[index].label} PDF script:\n${script}`
      )
    ]
      .filter(Boolean)
      .join("\n\n");
    transcript = asrResult.transcript;
    words = asrResult.words;
  } else if (contentType.includes("application/json")) {
    const body = (await request.json()) as {
      transcript?: string;
      llmModel?: string;
      context?: string;
      prosody?: ProsodyMetrics;
    };

    llmModel = resolveAllowedModel(body.llmModel, defaultLlm, LLM_MODELS);
    context = body.context?.trim() ?? "";
    prosody = parseProsody(body.prosody);

    if (!body.transcript || !body.transcript.trim()) {
      return Response.json(
        { error: "Provide either multipart 'audio' or JSON 'transcript'." },
        { status: 400 }
      );
    }

    const normalized = normalizeAsrOutput({ text: body.transcript });
    transcript = normalized.transcript;
    words = normalized.words;
    asrModel = "transcript-input";
  } else {
    return Response.json(
      {
        error:
          "Unsupported Content-Type. Send multipart/form-data with 'audio' or application/json with 'transcript'."
      },
      { status: 415 }
    );
  }

  if (!transcript.trim()) {
    return Response.json(
      {
        error:
          "No speech was detected in the audio clip. Try recording closer to the microphone."
      },
      { status: 422 }
    );
  }

  const metrics = computeDeterministicMetrics(words, prosody?.durationSec ?? 0);
  const timestampedTranscript = buildTimestampedTranscript(words);
  const messages = buildCoachingMessages({
    timestampedTranscript,
    transcript,
    metrics,
    prosody,
    context
  });

  const rawCoaching = await generateCoaching(env, llmModel, messages);
  const coaching = parseAndMergeCoaching(rawCoaching, metrics, prosody);

  const payload: AnalysisResponse = {
    transcript,
    words,
    models: {
      asr: asrModel,
      llm: llmModel
    },
    metrics,
    prosody,
    ...coaching
  };

  return Response.json(payload);
}

async function handleAnalyzeProject(request: Request, env: Env): Promise<Response> {
  const defaultLlm = env.DEFAULT_LLM_MODEL || LLM_MODELS[0].id;
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return Response.json(
      { error: "Expected application/json body for project analysis." },
      { status: 415 }
    );
  }

  const body = (await request.json()) as Partial<ProjectAnalysisRequest>;
  if (!body.projectName || !body.projectName.trim()) {
    return Response.json(
      { error: "Missing 'projectName' in request body." },
      { status: 400 }
    );
  }
  if (!Array.isArray(body.clips) || body.clips.length === 0) {
    return Response.json(
      { error: "Project must contain at least one analyzed clip." },
      { status: 400 }
    );
  }

  const llmModel = resolveAllowedModel(body.llmModel, defaultLlm, LLM_MODELS);
  const messages = buildProjectCoachingMessages({
    projectName: body.projectName.trim(),
    projectContext: body.projectContext?.trim(),
    clips: body.clips
  });

  const raw = await generateCoaching(
    env,
    llmModel,
    messages,
    PROJECT_ANALYSIS_JSON_SCHEMA
  );
  const result = parseProjectCoaching(raw, body.clips, llmModel);
  return Response.json(result);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({
        ok: true,
        service: "voicecritic",
        defaults: {
          asr: env.DEFAULT_ASR_MODEL || ASR_MODELS[0].id,
          llm: env.DEFAULT_LLM_MODEL || LLM_MODELS[0].id
        }
      });
    }

    if (url.pathname === "/api/models" && request.method === "GET") {
      return Response.json({
        asr: ASR_MODELS,
        llm: LLM_MODELS,
        defaults: {
          asr: env.DEFAULT_ASR_MODEL || ASR_MODELS[0].id,
          llm: env.DEFAULT_LLM_MODEL || LLM_MODELS[0].id
        }
      });
    }

    if (url.pathname === "/api/analyze" && request.method === "POST") {
      try {
        return await handleAnalyze(request, env);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Speech analysis failed.";
        return Response.json({ error: message }, { status: 500 });
      }
    }

    if (url.pathname === "/api/analyze-project" && request.method === "POST") {
      try {
        return await handleAnalyzeProject(request, env);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Project analysis failed.";
        return Response.json({ error: message }, { status: 500 });
      }
    }

    if (url.pathname.startsWith("/api/")) {
      try {
        const accountResponse = await handleAccountRoutes(request, env, url);
        if (accountResponse) return accountResponse;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Account request failed.";
        return Response.json({ error: message }, { status: 500 });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;
