import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PracticePage from "@/app/practice/page";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(to); } }));

const read = vi.fn();
const getUser = vi.fn();
const page = (lang = "en") => PracticePage({ searchParams: Promise.resolve({ lang }) });
const active = { is_active: true, must_change_password: false };
beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({data:{user:{id:"sample-person"}}});
  read.mockResolvedValue({data:active});
  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser },
    from: (name: string) => {
      expect(name).toBe("profiles");
      return {
        select(fields: string) { expect(fields).toBe("is_active, must_change_password"); return this; },
        eq(key: string, id: string) { expect([key,id]).toEqual(["id","sample-person"]); return this; },
        single: read,
      };
    },
  } as unknown as Awaited<ReturnType<typeof createClient>>);
});

describe("practice access and isolation", () => {
  it("requires an authenticated active profile and respects password changes", async () => {
    getUser.mockResolvedValueOnce({data:{user:null}});
    await expect(page()).rejects.toThrow("/login?next=/practice");
    expect(read).not.toHaveBeenCalled();
    read.mockResolvedValueOnce({data:{...active,is_active:false}});
    await expect(page()).rejects.toThrow(/^\/$/);
    read.mockResolvedValueOnce({data:{...active,must_change_password:true}});
    await expect(page()).rejects.toThrow("/set-password");
  });
  it("sends only the language to the client, even for an invalid selection", async () => {
    const spanish = await page("es");
    expect(spanish.props).toEqual({initialLang:"es"});
    expect(renderToStaticMarkup(spanish)).toContain("Práctica");
    const fallback = await page("other");
    expect(fallback.props).toEqual({initialLang:"en"});
    expect(renderToStaticMarkup(fallback)).toContain("Sample only. Nothing is saved.");
  });
});
