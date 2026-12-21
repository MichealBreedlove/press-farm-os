import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:".",testMatch:"**/*.qa.ts",workers:1,retries:0,timeout:90000,
  reporter:"list",use:{baseURL:"http://127.0.0.1:4173",browserName:"chromium"},
  webServer:{command:"npx --no-install vite --config tests/qa/vite.config.ts",url:"http://127.0.0.1:4173/tests/qa/",timeout:60000,reuseExistingServer:false,cwd:process.cwd()},
});
