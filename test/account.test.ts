import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

function createAccountEnv() {
  const storedAudio = new Map<string, Blob>();
  const clips = new Map<
    string,
    {
      id: string;
      projectId: string;
      audioKey: string;
      fileName: string;
      mimeType: string;
    }
  >();

  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          values = args;
          return this;
        },
        async first<T>() {
          if (sql.includes("FROM sessions s")) {
            return {
              id: "user-1",
              email: "speaker@example.com",
              display_name: "Speaker",
              expires_at: Date.now() + 60_000
            } as T;
          }
          if (sql.includes("FROM projects")) {
            return values[0] === "project-1" && values[1] === "user-1"
              ? ({ id: "project-1" } as T)
              : null;
          }
          if (sql.includes("FROM clips")) {
            const clip = clips.get(String(values[0]));
            if (!clip || values[1] !== "user-1") return null;
            if (sql.includes("audio_key")) {
              return {
                audio_key: clip.audioKey,
                file_name: clip.fileName,
                mime_type: clip.mimeType
              } as T;
            }
          }
          return null;
        },
        async run() {
          if (sql.startsWith("INSERT INTO clips")) {
            const [id, projectId, , , , fileName, mimeType, , audioKey] = values;
            clips.set(String(id), {
              id: String(id),
              projectId: String(projectId),
              audioKey: String(audioKey),
              fileName: String(fileName),
              mimeType: String(mimeType)
            });
          }
          return { success: true };
        }
      };
    }
  };

  const audioBucket = {
    async put(key: string, value: Blob) {
      storedAudio.set(key, value);
      return {};
    },
    async get(key: string) {
      const blob = storedAudio.get(key);
      return blob ? { body: blob.stream() } : null;
    },
    async delete(key: string) {
      storedAudio.delete(key);
    }
  };

  const env = {
    DB: db,
    AUDIO_BUCKET: audioBucket,
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    AI: { run: async () => ({}) }
  } as unknown as Env;

  return { env, clips };
}

describe("Cloud account audio storage", () => {
  it("stores uploaded audio under its project and serves it to the owner", async () => {
    const { env, clips } = createAccountEnv();
    const form = new FormData();
    form.append("audio", new File([new Uint8Array([10, 20, 30])], "pitch.wav", {
      type: "audio/wav"
    }));
    form.append("title", "Pitch");
    form.append("notes", "Opening section");

    const upload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/clips", {
        method: "POST",
        headers: { Cookie: "vc_session=test-token" },
        body: form
      }),
      env
    );

    expect(upload.status).toBe(200);
    const { clip } = (await upload.json()) as {
      clip: { id: string; projectId: string; audioAvailable: boolean };
    };
    expect(clip.projectId).toBe("project-1");
    expect(clip.audioAvailable).toBe(true);
    expect(clips.get(clip.id)?.projectId).toBe("project-1");

    const download = await worker.fetch(
      new Request(`https://example.com/api/clips/${clip.id}/audio`, {
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Type")).toBe("audio/wav");
    expect(Array.from(new Uint8Array(await download.arrayBuffer()))).toEqual([
      10, 20, 30
    ]);

    const unauthenticated = await worker.fetch(
      new Request(`https://example.com/api/clips/${clip.id}/audio`),
      env
    );
    expect(unauthenticated.status).toBe(401);
  });
});
