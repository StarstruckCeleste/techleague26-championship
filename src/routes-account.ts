import {
  clearSessionCookieHeader,
  createSession,
  getAuthenticatedUser,
  getSessionToken,
  hashPassword,
  sessionCookieHeader,
  verifyPassword
} from "./auth";
import type { Env } from "./types";

function parseJsonSafe(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function handleAccountRoutes(
  request: Request,
  env: Env,
  url: URL
): Promise<Response | null> {
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/auth/me" && method === "GET") {
    const user = await getAuthenticatedUser(request, env);
    return Response.json({ user });
  }

  if (path === "/api/auth/register" && method === "POST") {
    if (!env.DB) {
      return Response.json({ error: "Database not configured." }, { status: 500 });
    }
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      displayName?: string;
    };
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";
    const displayName = body.displayName?.trim() || email.split("@")[0] || "Speaker";

    if (!email.includes("@") || password.length < 8) {
      return Response.json(
        { error: "Provide a valid email and a password of at least 8 characters." },
        { status: 400 }
      );
    }

    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?")
      .bind(email)
      .first();
    if (existing) {
      return Response.json(
        { error: "An account with that email already exists." },
        { status: 409 }
      );
    }

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const now = Date.now();

    await env.DB.prepare(
      "INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(userId, email, displayName, passwordHash, now)
      .run();

    const token = await createSession(env.DB, userId);
    return Response.json(
      { user: { id: userId, email, displayName } },
      { headers: { "Set-Cookie": sessionCookieHeader(token, request) } }
    );
  }

  if (path === "/api/auth/login" && method === "POST") {
    if (!env.DB) {
      return Response.json({ error: "Database not configured." }, { status: 500 });
    }
    const body = (await request.json()) as { email?: string; password?: string };
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";

    const user = await env.DB.prepare(
      "SELECT id, email, display_name, password_hash FROM users WHERE email = ?"
    )
      .bind(email)
      .first<{
        id: string;
        email: string;
        display_name: string;
        password_hash: string;
      }>();

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return Response.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const token = await createSession(env.DB, user.id);
    return Response.json(
      { user: { id: user.id, email: user.email, displayName: user.display_name } },
      { headers: { "Set-Cookie": sessionCookieHeader(token, request) } }
    );
  }

  if (path === "/api/auth/logout" && method === "POST") {
    const token = getSessionToken(request);
    if (token && env.DB) {
      await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(token).run();
    }
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": clearSessionCookieHeader(request) } }
    );
  }

  // Authenticated cloud project routes
  if (path.startsWith("/api/projects") || path.startsWith("/api/clips")) {
    if (!env.DB) {
      return Response.json({ error: "Database not configured." }, { status: 500 });
    }
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    if (path === "/api/projects" && method === "GET") {
      const projRows = await env.DB.prepare(
        `SELECT id, name, context, asr_model, llm_model, project_analysis_json, created_at, updated_at
         FROM projects WHERE user_id = ? ORDER BY updated_at DESC`
      )
        .bind(user.id)
        .all<{
          id: string;
          name: string;
          context: string;
          asr_model: string;
          llm_model: string;
          project_analysis_json: string | null;
          created_at: number;
          updated_at: number;
        }>();

      const clipRows = await env.DB.prepare(
        `SELECT id, project_id, title, notes, file_name, mime_type, size, prosody_json, analysis_json, created_at
         FROM clips WHERE user_id = ? ORDER BY created_at ASC`
      )
        .bind(user.id)
        .all<{
          id: string;
          project_id: string;
          title: string;
          notes: string;
          file_name: string;
          mime_type: string;
          size: number;
          prosody_json: string | null;
          analysis_json: string | null;
          created_at: number;
        }>();

      const clipsByProject = new Map<string, unknown[]>();
      for (const c of clipRows.results ?? []) {
        const arr = clipsByProject.get(c.project_id) ?? [];
        arr.push({
          id: c.id,
          projectId: c.project_id,
          title: c.title,
          notes: c.notes,
          fileName: c.file_name,
          mimeType: c.mime_type,
          size: c.size,
          prosody: parseJsonSafe(c.prosody_json),
          analysis: parseJsonSafe(c.analysis_json),
          createdAt: c.created_at
        });
        clipsByProject.set(c.project_id, arr);
      }

      const projects = (projRows.results ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        context: p.context,
        asrModel: p.asr_model,
        llmModel: p.llm_model,
        projectAnalysis: parseJsonSafe(p.project_analysis_json),
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        clips: clipsByProject.get(p.id) ?? []
      }));

      return Response.json({ projects });
    }

    if (path === "/api/projects" && method === "POST") {
      const body = (await request.json()) as {
        name?: string;
        context?: string;
        asrModel?: string;
        llmModel?: string;
      };
      const name = body.name?.trim() || "Untitled Project";
      const id = crypto.randomUUID();
      const now = Date.now();
      const project = {
        id,
        name,
        context: (body.context || "").trim(),
        asrModel: body.asrModel || "@cf/deepgram/nova-3",
        llmModel: body.llmModel || "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        projectAnalysis: null,
        createdAt: now,
        updatedAt: now,
        clips: []
      };

      await env.DB.prepare(
        `INSERT INTO projects (id, user_id, name, context, asr_model, llm_model, project_analysis_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      )
        .bind(
          id,
          user.id,
          project.name,
          project.context,
          project.asrModel,
          project.llmModel,
          now,
          now
        )
        .run();

      return Response.json({ project });
    }

    const projMatch = path.match(/^\/api\/projects\/([^/]+)$/);
    if (projMatch && method === "PUT") {
      const projectId = projMatch[1];
      const body = (await request.json()) as {
        name?: string;
        context?: string;
        asrModel?: string;
        llmModel?: string;
        projectAnalysis?: unknown;
      };
      const now = Date.now();
      await env.DB.prepare(
        `UPDATE projects
         SET name = COALESCE(?, name),
             context = COALESCE(?, context),
             asr_model = COALESCE(?, asr_model),
             llm_model = COALESCE(?, llm_model),
             project_analysis_json = COALESCE(?, project_analysis_json),
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
        .bind(
          body.name?.trim() ?? null,
          body.context !== undefined ? body.context.trim() : null,
          body.asrModel ?? null,
          body.llmModel ?? null,
          body.projectAnalysis !== undefined
            ? JSON.stringify(body.projectAnalysis)
            : null,
          now,
          projectId,
          user.id
        )
        .run();

      return Response.json({ ok: true, updatedAt: now });
    }

    if (projMatch && method === "DELETE") {
      const projectId = projMatch[1];
      await env.DB.prepare("DELETE FROM clips WHERE project_id = ? AND user_id = ?")
        .bind(projectId, user.id)
        .run();
      await env.DB.prepare("DELETE FROM projects WHERE id = ? AND user_id = ?")
        .bind(projectId, user.id)
        .run();
      return Response.json({ ok: true });
    }

    const clipCreateMatch = path.match(/^\/api\/projects\/([^/]+)\/clips$/);
    if (clipCreateMatch && method === "POST") {
      const projectId = clipCreateMatch[1];
      const body = (await request.json()) as {
        id?: string;
        title?: string;
        notes?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        prosody?: unknown;
        analysis?: unknown;
      };
      const clipId = body.id || crypto.randomUUID();
      const now = Date.now();
      await env.DB.prepare(
        `INSERT OR REPLACE INTO clips
         (id, project_id, user_id, title, notes, file_name, mime_type, size, prosody_json, analysis_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          clipId,
          projectId,
          user.id,
          (body.title || "Untitled Clip").trim(),
          (body.notes || "").trim(),
          body.fileName || "clip.webm",
          body.mimeType || "audio/webm",
          Number(body.size ?? 0),
          body.prosody ? JSON.stringify(body.prosody) : null,
          body.analysis ? JSON.stringify(body.analysis) : null,
          now
        )
        .run();

      return Response.json({
        clip: {
          id: clipId,
          projectId,
          title: (body.title || "Untitled Clip").trim(),
          notes: (body.notes || "").trim(),
          fileName: body.fileName || "clip.webm",
          mimeType: body.mimeType || "audio/webm",
          size: Number(body.size ?? 0),
          prosody: body.prosody ?? null,
          analysis: body.analysis ?? null,
          createdAt: now
        }
      });
    }

    const clipDeleteMatch = path.match(/^\/api\/clips\/([^/]+)$/);
    if (clipDeleteMatch && method === "DELETE") {
      await env.DB.prepare("DELETE FROM clips WHERE id = ? AND user_id = ?")
        .bind(clipDeleteMatch[1], user.id)
        .run();
      return Response.json({ ok: true });
    }
  }

  return null;
}
