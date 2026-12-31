// Server reads in a preview use the shared database. Page rendering can bypass
// API middleware. Keep authentication working, but never forward data writes.
export const previewFetch: typeof fetch = async (input, init) => {
  const req = typeof input === "object" && "method" in input ? input : null;
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  const path = new URL(req?.url ?? String(input)).pathname;
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !path.startsWith("/auth/v1/")) {
    return Response.json({ message: "Preview is read-only.", code: "PREVIEW_ONLY" }, { status: 403 });
  }
  return fetch(input, init);
};

export const previewConnection = () => process.env.VERCEL_ENV === "preview" ? { fetch: previewFetch } : {};
