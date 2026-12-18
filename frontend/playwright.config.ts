import { defineConfig } from "@playwright/test";

const auth = Boolean(process.env.AUTH_TEST);
const preview = Boolean(process.env.PUBLIC_DEMO);
const baseURL = "http://127.0.0.1:8459";

export default defineConfig({
  testDir: "browser",
  testMatch: auth ? "auth.spec.ts" : "home.spec.ts",
  timeout: 40000,
  use: { baseURL, channel: process.env.PW_CHANNEL || "chrome" },
  webServer: {
    // Never attach to the user's dashboard or load the home mapping.
    command: auth
      ? "../.venv/bin/python -m uvicorn browser.auth_server:app --app-dir .. --host 127.0.0.1 --port 8459 --no-access-log"
      : preview
        ? "npm run preview -- --port 8459 --strictPort --outDir dist-public"
        : "../.venv/bin/python -m uvicorn backend.main:app --app-dir .. --host 127.0.0.1 --port 8459 --no-access-log",
    env: {
      DASHBOARD_MODE: "demo",
      DASHBOARD_ALLOWED_ORIGINS: baseURL,
      DEMO_PIN: "1234",
      SECURITY_PIN_SHA256: "",
      SECURITY_PIN_HASH: "",
    },
    url: baseURL,
    reuseExistingServer: false,
  },
});
