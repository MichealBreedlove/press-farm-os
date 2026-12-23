/**
 * Attach a receipt file to an expense from a Claude session.
 *
 *   node scripts/attach-receipt.mjs prepare <file> <expense id> <YYYY-MM> [name to show]
 *     prints the SQL that makes a one-time ticket; run it with the Supabase MCP
 *   SUPABASE_URL=… SUPABASE_ANON_KEY=… node scripts/attach-receipt.mjs send <file>
 *     sends the file within 15 minutes
 *
 * The token stays in a private temp file and is never printed; the database
 * gets only its hash. See supabase/functions/attach-receipt.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_BYTES = 15 * 1024 * 1024;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const quote = (s) => `'${s.replace(/'/g, "''")}'`;

/** Media type and file ending from the file's first bytes, never from its name. */
export function receiptKind(data) {
  const head = data.subarray(0, 12).toString("latin1");
  if (head.startsWith("%PDF-")) return { type: "application/pdf", ext: "pdf" };
  if (head.startsWith("\xff\xd8\xff")) return { type: "image/jpeg", ext: "jpg" };
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return { type: "image/png", ext: "png" };
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return { type: "image/webp", ext: "webp" };
  if (/^ftyp(heic|heix|hevc|mif1)$/.test(head.slice(4))) return { type: "image/heic", ext: "heic" };
  return null;
}

/** The SQL for one ticket. Throws on anything that is not a receipt for a real expense. */
export function ticketSql({ data, name, expenseId, month, token, stamp }) {
  const kind = receiptKind(data);
  if (!kind) throw new Error("A receipt must be a photo or a PDF.");
  if (data.length > MAX_BYTES) throw new Error("That file is too large (15 MB at most).");
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(expenseId)) throw new Error("That is not an expense id.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("The month must be YYYY-MM.");
  const slug = name.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "receipt";
  const values = [hash(token), expenseId, `${month}/${slug}-${stamp}.${kind.ext}`, name.slice(0, 200), kind.type].map(quote);
  return `insert into public.receipt_upload_tickets (token_hash, expense_id, receipt_path, receipt_name, receipt_type, bytes, sha256)\nvalues (${values.join(", ")}, ${data.length}, ${quote(hash(data))}) returning id, expires_at;`;
}

async function main([command, file, expenseId, month, name]) {
  if (!file || !["prepare", "send"].includes(command)) throw new Error("Usage: attach-receipt.mjs prepare <file> <expense id> <YYYY-MM> [name] | send <file>");
  const data = readFileSync(file);
  const tokenFile = join(tmpdir(), `receipt-ticket-${hash(data).slice(0, 16)}`);
  if (command === "prepare") {
    const token = randomBytes(32).toString("hex");
    const sql = ticketSql({ data, name: name || basename(file), expenseId: expenseId ?? "", month: month ?? "", token, stamp: Date.now() });
    rmSync(tokenFile, { force: true });
    writeFileSync(tokenFile, token, { mode: 0o600, flag: "wx" });
    console.log(sql);
    return;
  }
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: key } = process.env;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  const token = readFileSync(tokenFile, "utf8");
  const res = await fetch(`${url}/functions/v1/attach-receipt`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "x-receipt-ticket": token, "Content-Type": "application/octet-stream" },
    body: data,
  });
  console.log(res.status, await res.text());
  rmSync(tokenFile, { force: true });
  if (!res.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
