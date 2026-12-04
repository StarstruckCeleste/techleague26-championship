# VoiceCritic (Powered by Cloudflare Workers)

A deploy-ready Cloudflare Workers + Workers AI base template for analyzing spoken presentation clips and pinpointing timestamped improvements across **intonation**, **stuttering**, **filler words**, **word choice**, and **pacing**.

## Architecture & Workers AI Models

1. **Client Acoustic Prosody (`public/prosody.js`)**
   - Uses the Web Audio API (`AudioContext`) in the browser to measure pitch variation ($F_0$ mean, std dev, range), monotone windows, energy variance, and speaking-to-silence ratio directly from the audio waveform.
2. **Speech-to-Text on Workers AI (`src/index.ts`)**
   - **`@cf/deepgram/nova-3`** *(default)*: Word-level timestamps, confidence scores, punctuation, and `filler_words: true` to retain `"um"`, `"uh"`, and restarts.
   - **`@cf/openai/whisper-large-v3-turbo`** *(selectable)*: Multilingual transcription with VAD filtering.
3. **Deterministic Disfluency Telemetry (`src/analysis.ts`)**
   - Detects vocal fillers, immediate word/phrase repetitions (stutters), partial-word restarts, mid-sentence hesitations, and WPM pacing.
4. **Script PDF Extraction on Workers AI (`src/pdf.ts`)**
   - Optional project and clip scripts can be uploaded as PDF files (up to 10 MB).
   - **`@cf/google/gemma-4-26b-a4b-it`** extracts script text from each PDF; the extracted text is added as context for speech coaching.
5. **Coaching Critique on Workers AI (`src/analysis.ts`)**
   - **`@cf/meta/llama-3.3-70b-instruct-fp8-fast`** *(default)*, **`@cf/meta/llama-4-scout-17b-16e-instruct`**, or **`@cf/qwen/qwen3-30b-a3b-fp8`** via JSON-schema structured output to generate timestamped fixes and rewrite suggestions.

> Browse available models in your Cloudflare dashboard under **AI → Workers AI → Models** or via `GET /api/models`.

## Local Development

```bash
npm install
npm run cf-typegen
npx wrangler r2 bucket create voicecritic-audio
npx wrangler d1 migrations apply voicecritic-db --local
npm run dev
```

> **Note:** Workers AI (`env.AI`) executes remotely on Cloudflare's GPU network even during `wrangler dev`, so you must authenticate first with `npx wrangler login`.

Signed-in projects and clip metadata are stored in D1. Uploaded audio and
script PDF files are stored privately in the `voicecritic-audio` R2 bucket and
are only served to the owning account. Create that bucket before deploying, and
apply D1 migrations to the remote database with
`npx wrangler d1 migrations apply voicecritic-db --remote`.
Guest projects, script PDFs, and audio remain local in browser IndexedDB.

## Verification

```bash
npm run typecheck
npm test
```

## Deploy to Cloudflare Workers

```bash
npx wrangler login
npm run deploy
```

If you have multiple Cloudflare accounts, set `CLOUDFLARE_ACCOUNT_ID` or add `"account_id": "<your-account-id>"` to `wrangler.jsonc`.
