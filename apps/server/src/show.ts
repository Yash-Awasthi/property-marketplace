import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { demoMap } from "./demo-map.ts";

/** `pnpm demo`: gets the map, builds the website with it, and opens the full market. */
const root = fileURLToPath(new URL("../../../", import.meta.url));
const get = (name: string) =>
  spawnSync(process.execPath, [join(root, "scripts/get-map.mjs"), name], { stdio: "inherit" }).status === 0;
const env = { ...process.env, ...demoMap(join(root, ".data/map"), get, process.env) };

// On Windows pnpm is a script, which only a shell starts.
const build = spawnSync("pnpm build", { cwd: root, env, stdio: "inherit", shell: true });
if (build.status !== 0) process.exit(build.status ?? 1);

// Over the channel the system hears that this has ended, and stops its database.
const system = spawn(process.execPath, [join(import.meta.dirname, "dev.ts"), "--built", "--show"], {
  env,
  stdio: ["inherit", "inherit", "inherit", "ipc"],
});
// Ctrl+C reaches the system too. This waits until it has stopped.
process.on("SIGINT", () => {});
system.on("exit", (code) => process.exit(code ?? 1));
