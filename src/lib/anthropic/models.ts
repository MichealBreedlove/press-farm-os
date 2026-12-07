/**
 * The Claude models the site runs on, and the names the pages show for them.
 * Change a model here and its on-page label follows — the Planting Calendar's
 * "AI Recommendations" card went on saying "Opus 4.7" after the model moved
 * to Opus 5.5, because the name was typed into the page.
 *
 * No SDK import in this file, so client components can read the labels
 * without pulling the SDK into the browser bundle.
 */

/**
 * "claude-opus-5-5" → "Claude Opus 5.5". A dated ID keeps its version only
 * ("claude-haiku-4-5-20251001" → "Claude Haiku 4.5"). Anything that is not
 * shaped like a Claude model ID is returned as written.
 */
export function modelLabel(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)(?:-|$)/.exec(id);
  if (!m) return id;
  return `Claude ${m[1].charAt(0).toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`;
}

/**
 * Reasoning features: the catalog audit, crop recommendations (the "AI
 * Recommendations" card on the Planting Calendar) and the Spanish task
 * translations. Claude Opus 5.5 since 2026-12-07 (Micheal's ask; the first
 * two ran on Opus 4.7 before).
 *
 * Opus 5.5 always thinks: send `thinking: { type: "adaptive" }` or leave the
 * field out — `disabled` and a fixed `budget_tokens` are rejected with a 400,
 * and so is forced tool use. Thinking tokens count against `max_tokens`, so
 * leave room for the answer.
 */
export const OPUS_MODEL = "claude-opus-5-5";
export const OPUS_LABEL = modelLabel(OPUS_MODEL);

/**
 * Quick, high-volume calls: inbound-email extraction, item drafting (single
 * and bulk) and the weekly digest note. Claude Haiku 5.5 since 2026-12-07
 * (Micheal's ask; Haiku 4.5 before). `scripts/ai-fill-items.ts` names the
 * same ID itself — keep the two in step.
 *
 * What changed against Haiku 4.5, and what the call sites do about it:
 *  - Thinking is on by default and counts against `max_tokens`. These calls
 *    never used thinking, so the free-text / JSON ones send
 *    `output_config: { effort: "low" }` and a roomier `max_tokens`.
 *  - A forced `tool_choice` is still accepted (the extraction calls use one);
 *    the reply then starts with the tool call and has no thinking block.
 *  - The same text is about 30% more tokens, so every limit was raised.
 *  - `temperature` / `top_p` / `top_k`, an assistant prefill and a fixed
 *    `budget_tokens` are rejected or to be left out — none of the calls send
 *    them. Pick reply blocks by `type`, never by position.
 */
export const HAIKU_MODEL = "claude-haiku-5-5";
export const HAIKU_LABEL = modelLabel(HAIKU_MODEL);
