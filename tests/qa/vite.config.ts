import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
export default defineConfig({
  plugins:[react()],
  resolve:{alias:{
    "@/lib/supabase/client":path.resolve(process.cwd(),"tests/qa/harvest-stubs.ts"),
    "next/navigation":path.resolve(process.cwd(),"tests/qa/harvest-stubs.ts"),
    "next/image":path.resolve(process.cwd(),"tests/qa/harvest-stubs.ts"),
    "next/link":path.resolve(process.cwd(),"tests/qa/link.tsx"),
    "@":path.resolve(process.cwd(),"src"),
  }},
  define:{"process.env":"{}"},
  server:{host:"127.0.0.1",port:4173,strictPort:true},
});
