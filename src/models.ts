export interface ModelCatalogEntry {
  id: string;
  label: string;
  task: "asr" | "llm";
  description: string;
  recommended?: boolean;
}

export const ASR_MODELS: ModelCatalogEntry[] = [
  {
    id: "@cf/deepgram/nova-3",
    label: "Deepgram Nova-3",
    task: "asr",
    description:
      "Fast, high-accuracy ASR with word timestamps, filler word retention, and utterance segmentation.",
    recommended: true
  },
  {
    id: "@cf/openai/whisper-large-v3-turbo",
    label: "OpenAI Whisper Large v3 Turbo",
    task: "asr",
    description:
      "Multilingual speech recognition and translation model with VAD filtering and segment outputs."
  }
];

export const LLM_MODELS: ModelCatalogEntry[] = [
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    label: "Llama 3.3 70B Instruct (FP8 Fast)",
    task: "llm",
    description:
      "High-capability reasoning and JSON-schema structured coaching feedback at low latency.",
    recommended: true
  },
  {
    id: "@cf/meta/llama-4-scout-17b-16e-instruct",
    label: "Llama 4 Scout 17B 16E Instruct",
    task: "llm",
    description:
      "Mixture-of-Experts model suited for nuanced critique and rewriting suggestions."
  },
  {
    id: "@cf/qwen/qwen3-30b-a3b-fp8",
    label: "Qwen 3 30B A3B (FP8)",
    task: "llm",
    description:
      "Strong analytical instruction model for detailed rhetorical and structural feedback."
  }
];

export function resolveAllowedModel(
  requested: string | null | undefined,
  fallback: string,
  catalog: ModelCatalogEntry[]
): string {
  if (!requested) return fallback;
  const trimmed = requested.trim();
  if (catalog.some((entry) => entry.id === trimmed)) {
    return trimmed;
  }
  return fallback;
}
