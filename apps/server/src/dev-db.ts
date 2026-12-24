import { fileURLToPath } from "node:url";
import { startLocal } from "./local-postgres.ts";

const folder = fileURLToPath(new URL("../../../.data/postgres", import.meta.url));
const { server, applied } = await startLocal(folder, 55432, true);
console.log(`Database ready on port 55432. New migrations: ${applied.join(", ") || "none"}. Press Ctrl+C to stop.`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await server.stop();
    process.exit(0);
  });
}
