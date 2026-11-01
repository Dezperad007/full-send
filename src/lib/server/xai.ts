import "server-only";
import { privateConfig } from "@/config/private-config";

export class AiUnavailableError extends Error {}

type ResponsesOutput = {
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  output_text?: string;
  error?: { message?: string };
};

/**
 * Minimal xAI Responses API client (POST /v1/responses). Returns raw text.
 * Never exposes the key to the client.
 */
export async function grokText(opts: {
  system: string;
  user: string;
  json?: boolean;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<string> {
  if (!privateConfig.xaiApiKey) throw new AiUnavailableError("XAI_API_KEY not configured");
  const res = await fetch(`${privateConfig.xaiBaseUrl}/responses`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${privateConfig.xaiApiKey}`,
    },
    body: JSON.stringify({
      model: privateConfig.xaiModel,
      input: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.user },
      ],
      max_output_tokens: opts.maxOutputTokens ?? 1200,
      store: false,
      ...(opts.json ? { text: { format: { type: "json_object" } } } : {}),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
  });
  const body = (await res.json().catch(() => ({}))) as ResponsesOutput;
  if (!res.ok) throw new Error(body.error?.message ?? `xAI error ${res.status}`);
  if (body.output_text) return body.output_text;
  const text = (body.output ?? [])
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === "output_text" && c.text)
    .map((c) => c.text)
    .join("");
  if (!text) throw new Error("Empty response from Grok");
  return text;
}

export function extractJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Grok returned no JSON");
  return JSON.parse(m[0]);
}

/** Tiny in-memory per-IP rate limiter (best-effort, per instance). */
const hits = new Map<string, number[]>();
export function rateLimited(ip: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > limit;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
