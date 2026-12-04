import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";

function createAccountEnv() {
  const storedAudio = new Map<string, Blob>();
  const projects = new Map([
    [
      "project-1",
      {
        id: "project-1",
        user_id: "user-1",
        name: "Pitch",
        context: "",
        script: "Project introduction",
        script_pdf_key: null as string | null,
        script_pdf_name: null as string | null,
        asr_model: "@cf/deepgram/nova-3",
        llm_model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        project_analysis_json: null,
        created_at: Date.now(),
        updated_at: Date.now()
      }
    ]
  ]);
  const clips = new Map<
    string,
    {
      id: string;
      project_id: string;
      user_id: string;
      title: string;
      notes: string;
      script: string;
      script_pdf_key: string | null;
      script_pdf_name: string | null;
      file_name: string;
      mime_type: string;
      size: number;
      audio_key: string;
      prosody_json: string | null;
      analysis_json: string | null;
      created_at: number;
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
            const project = projects.get(String(values[0]));
            if (!project || project.user_id !== values[1]) return null;
            return (sql.includes("script_pdf_key")
              ? {
                  id: project.id,
                  script_pdf_key: project.script_pdf_key,
                  script_pdf_name: project.script_pdf_name
                }
              : { id: project.id }) as T;
          }
          if (sql.includes("FROM clips")) {
            const clip = clips.get(String(values[0]));
            if (!clip || clip.user_id !== values[1]) return null;
            if (sql.includes("audio_key") && sql.includes("script_pdf_key")) {
              return {
                audio_key: clip.audio_key,
                script_pdf_key: clip.script_pdf_key
              } as T;
            }
            if (sql.includes("audio_key")) {
              return {
                audio_key: clip.audio_key,
                file_name: clip.file_name,
                mime_type: clip.mime_type
              } as T;
            }
            if (sql.includes("script_pdf_key")) {
              return {
                id: clip.id,
                script_pdf_key: clip.script_pdf_key,
                script_pdf_name: clip.script_pdf_name
              } as T;
            }
            return { id: clip.id } as T;
          }
          return null;
        },
        async all<T>() {
          if (sql.includes("FROM projects")) {
            return {
              results: [...projects.values()].filter(
                (project) => project.user_id === values[0]
              ) as T[]
            };
          }
          if (sql.includes("FROM clips")) {
            return {
              results: [...clips.values()].filter(
                (clip) => clip.user_id === values[0]
              ) as T[]
            };
          }
          return { results: [] as T[] };
        },
        async run() {
          if (sql.startsWith("UPDATE projects")) {
            if (sql.includes("script_pdf_key = ?, script_pdf_name = ?, updated_at")) {
              const project = projects.get(String(values[3]));
              if (project && project.user_id === values[4]) {
                project.script_pdf_key = String(values[0]);
                project.script_pdf_name = String(values[1]);
              }
            } else {
              const project = projects.get(String(values[9]));
              if (project && project.user_id === values[10]) {
                if (values[2] !== null) project.script = String(values[2]);
                if (values[3] !== null) project.script_pdf_key = String(values[3]);
                if (values[4] !== null) project.script_pdf_name = String(values[4]);
              }
            }
          }
          if (sql.startsWith("INSERT INTO clips")) {
            const [
              id,
              project_id,
              user_id,
              title,
              notes,
              script,
              script_pdf_key,
              script_pdf_name,
              file_name,
              mime_type,
              size,
              audio_key,
              prosody_json,
              analysis_json,
              created_at
            ] = values;
            clips.set(String(id), {
              id: String(id),
              project_id: String(project_id),
              user_id: String(user_id),
              title: String(title),
              notes: String(notes),
              script: String(script),
              script_pdf_key: script_pdf_key === null ? null : String(script_pdf_key),
              script_pdf_name: script_pdf_name === null ? null : String(script_pdf_name),
              file_name: String(file_name),
              mime_type: String(mime_type),
              size: Number(size),
              audio_key: String(audio_key),
              prosody_json: prosody_json === null ? null : String(prosody_json),
              analysis_json: analysis_json === null ? null : String(analysis_json),
              created_at: Number(created_at)
            });
          }
          if (sql.startsWith("UPDATE clips")) {
            if (sql.includes("script_pdf_key = ?")) {
              const clip = clips.get(String(values[2]));
              if (clip && clip.user_id === values[3]) {
                clip.script_pdf_key = String(values[0]);
                clip.script_pdf_name = String(values[1]);
              }
            } else {
              const clip = clips.get(String(values[5]));
              if (clip && clip.user_id === values[6]) {
                if (values[0] !== null) clip.title = String(values[0]);
                if (values[1] !== null) clip.notes = String(values[1]);
                if (values[2] !== null) clip.script = String(values[2]);
              }
            }
          }
          if (sql.startsWith("DELETE FROM clips")) {
            const clip = clips.get(String(values[0]));
            if (clip && clip.user_id === values[1]) {
              clips.delete(String(values[0]));
            }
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
      return blob ? { body: blob.stream(), httpMetadata: { contentType: "application/pdf" } } : null;
    },
    async delete(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        storedAudio.delete(key);
      }
    }
  };

  const env = {
    DB: db,
    AUDIO_BUCKET: audioBucket,
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    AI: { run: async () => ({}) }
  } as unknown as Env;

  return { env, clips, storedAudio };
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
    form.append("script", "Welcome to our pitch.");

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
      clip: {
        id: string;
        projectId: string;
        audioAvailable: boolean;
        script: string;
      };
    };
    expect(clip.projectId).toBe("project-1");
    expect(clip.audioAvailable).toBe(true);
    expect(clip.script).toBe("Welcome to our pitch.");
    expect(clips.get(clip.id)?.project_id).toBe("project-1");
    expect(clips.get(clip.id)?.script).toBe("Welcome to our pitch.");

    const projectUpdate = await worker.fetch(
      new Request("https://example.com/api/projects/project-1", {
        method: "PUT",
        headers: {
          Cookie: "vc_session=test-token",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ script: "Revised project introduction" })
      }),
      env
    );
    expect(projectUpdate.status).toBe(200);
    const clipUpdate = await worker.fetch(
      new Request(`https://example.com/api/clips/${clip.id}`, {
        method: "PUT",
        headers: {
          Cookie: "vc_session=test-token",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ script: "Revised clip script" })
      }),
      env
    );
    expect(clipUpdate.status).toBe(200);
    expect(clips.get(clip.id)?.script).toBe("Revised clip script");

    const projectList = await worker.fetch(
      new Request("https://example.com/api/projects", {
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    const projectData = (await projectList.json()) as {
      projects: Array<{
        script: string;
        clips: Array<{ id: string; script: string }>;
      }>;
    };
    expect(projectData.projects[0].script).toBe("Revised project introduction");
    expect(projectData.projects[0].clips[0]).toMatchObject({
      id: clip.id,
      script: "Revised clip script"
    });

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

  it("stores project and clip script PDFs and rejects non-PDF uploads", async () => {
    const { env, clips, storedAudio } = createAccountEnv();
    const invalidForm = new FormData();
    invalidForm.append(
      "scriptPdf",
      new File(["not a PDF"], "script.txt", { type: "text/plain" })
    );
    const invalidUpload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/script-pdf", {
        method: "PUT",
        headers: { Cookie: "vc_session=test-token" },
        body: invalidForm
      }),
      env
    );
    expect(invalidUpload.status).toBe(400);
    const invalidData = (await invalidUpload.json()) as { error: string };
    expect(invalidData.error).toMatch(/PDF/i);

    const invalidPdfForm = new FormData();
    invalidPdfForm.append(
      "scriptPdf",
      new File(["not a PDF"], "script.pdf", { type: "application/pdf" })
    );
    const invalidPdfUpload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/script-pdf", {
        method: "PUT",
        headers: { Cookie: "vc_session=test-token" },
        body: invalidPdfForm
      }),
      env
    );
    expect(invalidPdfUpload.status).toBe(400);

    const pdf = new File(["%PDF-1.7\nPresentation script"], "script.pdf", {
      type: "application/pdf"
    });
    const projectForm = new FormData();
    projectForm.append("scriptPdf", pdf);
    const projectUpload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/script-pdf", {
        method: "PUT",
        headers: { Cookie: "vc_session=test-token" },
        body: projectForm
      }),
      env
    );
    expect(projectUpload.status).toBe(200);
    expect((await projectUpload.json())).toMatchObject({
      scriptPdfAvailable: true,
      scriptPdfName: "script.pdf"
    });

    const projectDownload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/script-pdf", {
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    expect(projectDownload.status).toBe(200);
    expect(await projectDownload.text()).toContain("Presentation script");

    const clipForm = new FormData();
    clipForm.append("audio", new File(["audio"], "pitch.wav", { type: "audio/wav" }));
    clipForm.append("title", "Pitch");
    clipForm.append("scriptPdf", pdf);
    const clipUpload = await worker.fetch(
      new Request("https://example.com/api/projects/project-1/clips", {
        method: "POST",
        headers: { Cookie: "vc_session=test-token" },
        body: clipForm
      }),
      env
    );
    expect(clipUpload.status).toBe(200);
    const { clip } = (await clipUpload.json()) as {
      clip: { id: string; scriptPdfAvailable: boolean; scriptPdfName: string };
    };
    expect(clip).toMatchObject({
      scriptPdfAvailable: true,
      scriptPdfName: "script.pdf"
    });
    expect(clips.get(clip.id)?.script_pdf_name).toBe("script.pdf");

    const clipDownload = await worker.fetch(
      new Request(`https://example.com/api/clips/${clip.id}/script-pdf`, {
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    expect(clipDownload.status).toBe(200);
    expect(await clipDownload.text()).toContain("Presentation script");

    const projectList = await worker.fetch(
      new Request("https://example.com/api/projects", {
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    const projectData = (await projectList.json()) as {
      projects: Array<{
        scriptPdfAvailable: boolean;
        clips: Array<{ scriptPdfAvailable: boolean }>;
      }>;
    };
    expect(projectData.projects[0].scriptPdfAvailable).toBe(true);
    expect(projectData.projects[0].clips[0].scriptPdfAvailable).toBe(true);

    const savedClip = clips.get(clip.id);
    const clipObjectKeys = [savedClip?.audio_key, savedClip?.script_pdf_key].filter(
      (key): key is string => Boolean(key)
    );
    expect(clipObjectKeys).toHaveLength(2);

    const clipDelete = await worker.fetch(
      new Request(`https://example.com/api/clips/${clip.id}`, {
        method: "DELETE",
        headers: { Cookie: "vc_session=test-token" }
      }),
      env
    );
    expect(clipDelete.status).toBe(200);
    expect(clips.has(clip.id)).toBe(false);
    for (const key of clipObjectKeys) {
      expect(storedAudio.has(key)).toBe(false);
    }
  });
});
