# VoiceCritic

VoiceCritic is an AI-powered speech and presentation coach built and deployed on Cloudflare. Record or upload short clips, organize them into projects, and get timestamped feedback on delivery, pacing, word choice, fillers, and stuttering—all through one application.

**Try it:** [voicecritic.starstruckceleste-5db.workers.dev](https://voicecritic.starstruckceleste-5db.workers.dev)

## What it does

- Record audio in the browser or upload an existing clip.
- Group clips into projects with shared presentation context.
- Attach an optional PDF script to a project or an individual clip. PDF scripts are limited to 10 MB.
- Analyze a clip or synthesize a coaching report across a project.
- Review a transcript, speech metrics, scores, and timestamped suggestions.
- Use the app as a guest with browser-local storage, or create an account to save projects and clips in the cloud.

## How analysis works

1. The browser measures acoustic features such as pitch variation and speaking-to-silence ratio.
2. Workers AI transcribes speech and provides word-level timing.
3. Deterministic analysis measures pace, fillers, repetitions, and pauses.
4. If a PDF script is attached, the Worker extracts its selectable text and adds it to the coaching context.
5. A coaching model returns scores, strengths, and timestamped suggestions.

The app defaults to Deepgram Nova-3 for transcription and Llama 3.3 for coaching. Whisper Large v3 Turbo and additional coaching models can be selected in the interface.

## Technology

- **Frontend:** HTML, CSS, and JavaScript; Web Audio API for browser-side prosody analysis
- **Application logic and global deployment:** Cloudflare Workers, serving the API and static frontend
- **AI inference:** Workers AI for transcription and speech coaching
- **Account data:** Cloudflare D1
- **Uploaded audio and PDFs:** private Cloudflare R2 bucket
- **Tests:** Vitest; TypeScript type checking

The application, API, AI inference, database, and file storage are configured together in `wrangler.jsonc` and deployed with `npm run deploy`. No separate app host, AI platform, database service, or object-storage provider is needed.

Guest projects and files remain in IndexedDB in the browser. For signed-in accounts, D1 stores project and clip metadata, while R2 stores audio and PDF contents. File routes require authentication.

## Run locally

### Prerequisites

- Node.js and npm
- A Cloudflare account with Workers AI available
- Cloudflare R2 enabled, plus the configured R2 bucket
- The configured D1 database

### Setup

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create voicecritic-audio
npx wrangler d1 migrations apply voicecritic-db --local
npm run dev
```

Workers AI requests run on Cloudflare, including when using `wrangler dev`, so authenticate with Wrangler before testing analysis. If the bucket already exists, skip the bucket-creation command.

The Cloudflare account, D1 database, R2 bucket name, and default models are configured in `wrangler.jsonc`. Update those values for your own Cloudflare setup.

## Deploy

Enable R2 in your Cloudflare account and make sure the bucket name in `wrangler.jsonc` matches the bucket you create. Then apply the schema and deploy:

```bash
npx wrangler login
npx wrangler r2 bucket create voicecritic-audio
npx wrangler d1 migrations apply voicecritic-db --remote
npm run deploy
```

If the bucket already exists, omit `wrangler r2 bucket create`. If you use multiple Cloudflare accounts, set `CLOUDFLARE_ACCOUNT_ID` or configure `account_id` in `wrangler.jsonc`.

## Verify

```bash
npm run typecheck
npm test
```
