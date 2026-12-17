import { parseAppEnv } from "../domain/network";
import { startServer } from "./app";

const parsed = parseAppEnv(process.env);
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(1);
}

const running = await startServer(parsed.value);
const label = parsed.value.demo ? "demo" : "live";
console.log(`Dashboard listening on ${running.url} (${label})`);

async function shutdown(): Promise<void> {
  await running.close();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
