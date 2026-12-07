import type Anthropic from "@anthropic-ai/sdk";
import { CATEGORY_LABELS } from "@/lib/constants";
import type { ItemCategory } from "@/types";
import { HAIKU_MODEL } from "@/lib/anthropic/models";

// JSON Schema for the structured output. Empty strings signal "model
// doesn't know / doesn't apply" so the client can treat them as "skip"
// without dragging null-handling through every form field. days_to_maturity
// returns 0 when unknown for the same reason.
export const DRAFT_ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    chef_notes: {
      type: "string",
      description:
        "One short sentence aimed at a working chef ordering this item: flavor, texture, ideal use. Empty string if nothing useful to say.",
    },
    growing_notes: {
      type: "string",
      description:
        "Two or three sentences on cultivation specifics relevant to a small organic operation: harvest timing, succession potential, common pitfalls. Empty string if not applicable.",
    },
    season_note: {
      type: "string",
      description:
        "Expected availability in Yountville, CA (USDA zone 9b, Mediterranean climate). Examples: 'Peak in late summer', 'Cool-season crop, spring + fall'. Empty string if not applicable.",
    },
    days_to_maturity: {
      type: "integer",
      description:
        "Approximate days from sow (or transplant) to first harvest. Always provide a best-estimate value: typical numbers are 21-35 for microgreens, 45-75 for lettuces and quick herbs, 60-90 for most leafy greens, 90-150 for fruiting vegetables, 70-120 for cut flowers. For perennial herbs and flowers (rosemary, thyme, lavender, perennial flowers), use the days to first usable harvest from a transplant — 60-90 is typical. Use 0 ONLY for kits and non-plant catalog items.",
    },
    sun_requirement: {
      type: "string",
      enum: ["full_sun", "part_shade", "sun_part_shade", "shade", ""],
      description:
        "Sun requirement. Always pick the best fit for the crop — most edible plants are full_sun, leafy greens and lettuces in summer benefit from sun_part_shade, woodland herbs (sorrel, ramps, mint) prefer part_shade. Use empty string ONLY for kits and non-plant catalog items.",
    },
    sow_method: {
      type: "string",
      enum: ["direct_seed", "transplant", "both", ""],
      description:
        "Recommended sow method for a small organic farm. Always pick the best fit: direct_seed for root crops and many quick greens, transplant for fruiting crops (tomato, pepper, eggplant) and most flowers, both when either works. Use empty string ONLY for kits and non-plant catalog items.",
    },
    sow_depth: {
      type: "string",
      description:
        "Sowing depth as a short phrase. Always provide a best estimate: 'surface' for tiny seeds (lettuce, basil, most flowers), '1/4 in' for small seeds, '1/2 in' for medium seeds, '1 in' for beans/peas/squash, '2 in' for garlic. Use empty string ONLY for kits and non-plant catalog items.",
    },
    plant_spacing: {
      type: "string",
      description:
        "In-row spacing between plants. Always provide a best estimate: '2-4 in' for microgreens densely sown, '6-9 in' for lettuces and bunching greens, '12 in' for most herbs, '18-24 in' for medium fruiting crops, '24-36 in' for large crops (tomato, squash, sunflower). Use empty string ONLY for kits and non-plant catalog items.",
    },
  },
  required: [
    "chef_notes",
    "growing_notes",
    "season_note",
    "days_to_maturity",
    "sun_requirement",
    "sow_method",
    "sow_depth",
    "plant_spacing",
  ],
} as const;

export const DRAFT_ITEM_SYSTEM_PROMPT = `You are a horticulture expert helping a small organic farm in Yountville, California (Napa Valley, Mediterranean climate, USDA zone 9b). The farm grows produce, herbs, flowers, and microgreens for high-end restaurants in the area.

Given basic information about an item the farm grows, generate concise descriptions and growing parameters. Be specific to varieties when you know them. Restrained, knowledgeable tone — no marketing language, no superlatives, no "delightful" or "vibrant".

Calibrate growing values to Johnny's Selected Seeds standards (johnnyseeds.com Growers Library) — that's the farm's reference catalog. Use the typical values Johnny's publishes for the crop and variety: days to maturity, in-row spacing, sow depth, sun preference, and direct-seed vs. transplant recommendation. When Johnny's gives a range (e.g. "55-70 days"), pick the midpoint or the value most appropriate for a Napa Valley climate.

ALWAYS fill in every growing-condition field (days_to_maturity, sun_requirement, sow_method, sow_depth, plant_spacing) with your best estimate. These fields exist so the farmer doesn't have to look them up — leaving them empty defeats the point. If you're uncertain about a specific variety, give the typical value for that crop family. The only time to leave growing-condition fields empty is for non-plant catalog items like kits or assemblies.

For chef_notes / growing_notes / season_note, you may use the empty string ("") if you genuinely have nothing useful to add — but try to provide something for plant items.

Output JSON matching the schema. Do not add commentary outside the JSON.`;

export interface DraftItemInput {
  name: string;
  variety?: string | null;
  color?: string | null;
  category?: ItemCategory | string | null;
  source?: string | null;
}

export interface DraftItemOutput {
  chef_notes: string;
  growing_notes: string;
  season_note: string;
  days_to_maturity: number;
  sun_requirement: string;
  sow_method: string;
  sow_depth: string;
  plant_spacing: string;
}

/**
 * Single-item drafter. Calls Claude Haiku (`HAIKU_MODEL`) with the structured
 * output schema and returns the parsed result. Throws on any failure
 * — caller decides how to handle. The single-item route surfaces the
 * error to the form; the bulk-fill route catches and records per-item
 * so one failure doesn't bring down the whole batch.
 */
export async function draftItemContent(
  client: Anthropic,
  input: DraftItemInput,
): Promise<DraftItemOutput> {
  const name = input.name.trim();
  const variety = (input.variety ?? "").trim();
  const color = (input.color ?? "").trim();
  const category = input.category as ItemCategory | undefined;
  const source = (input.source ?? "").trim();

  const userMessage = [
    `Item name: ${name}`,
    variety && `Variety: ${variety}`,
    color && `Color: ${color}`,
    category && `Category: ${CATEGORY_LABELS[category as ItemCategory] ?? category}`,
    source && `Seed source: ${source}`,
  ]
    .filter(Boolean)
    .join("\n");

  const response = await client.messages.create({
    model: HAIKU_MODEL,
    // Haiku 5.5 thinks by default and thinking counts against this cap; a
    // reply cut short is JSON that will not parse. Low effort keeps the bulk
    // fill (30 items a request, 60 s budget) quick.
    max_tokens: 4096,
    system: DRAFT_ITEM_SYSTEM_PROMPT,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: DRAFT_ITEM_SCHEMA as any,
      },
    },
    messages: [{ role: "user", content: userMessage }],
  });

  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("Empty response from model");
  }

  return JSON.parse(textBlock.text) as DraftItemOutput;
}
