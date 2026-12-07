import Anthropic from "@anthropic-ai/sdk";

/**
 * Shared Anthropic client for AI-powered admin features.
 *
 * Server-only — never instantiate from a client component. The API key
 * lives in ANTHROPIC_API_KEY (Vercel env var, not exposed to the
 * browser). Returns null when the key isn't set so callers can return a
 * clean error instead of crashing the page; this keeps the AI features
 * gracefully "off" until the key is configured.
 */
let cachedClient: Anthropic | null = null;

export function getAnthropicClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new Anthropic({ apiKey });
  }
  return cachedClient;
}

/**
 * The Claude model behind the site's reasoning features: the catalog audit,
 * crop recommendations and the Spanish task translations. One place to change
 * it. Claude Opus 5.5 (set 2026-12-07, Micheal's ask; the first two ran on
 * Opus 4.7 before).
 *
 * Opus 5.5 always thinks: send `thinking: { type: "adaptive" }` or leave the
 * field out — `disabled` and a fixed `budget_tokens` are rejected with a 400,
 * and so is forced tool use. Thinking tokens count against `max_tokens`, so
 * leave room for the answer.
 *
 * The quick, high-volume calls (inbound-email extraction, item drafting, the
 * weekly digest note) name their own Haiku model and are not affected.
 */
export const OPUS_MODEL = "claude-opus-5-5";

export const ANTHROPIC_KEY_MISSING_ERROR =
  "Claude API key not configured. Add ANTHROPIC_API_KEY to your Vercel environment variables.";
