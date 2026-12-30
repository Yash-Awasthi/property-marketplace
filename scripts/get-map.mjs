// Puts our map into .data/map: `pnpm map` for Chhattisgarh, `pnpm map india` for the whole country.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const MAPS = {
  chhattisgarh: { box: "80.1,17.7,84.5,24.2", size: "about 230 MB" },
  india: { box: "68.0,6.5,97.5,37.1", size: "about 5.5 GB" },
};
const SOURCE = "https://build.protomaps.com";
/** A copy beside our own release, for a day on which the source or its program cannot be reached. */
const COPIES = {
  chhattisgarh: [
    "https://github.com/Yash-Awasthi/property-marketplace/releases/download/v1.0.0/chhattisgarh.pmtiles",
    "5a94f02e723574b3a7d84a9d816388c91ac06778c02fc87c25e8f7fc68373a22",
  ],
};

/** The program that cuts a part out of the map of the world, by system. The sums are those of its release. */
const VERSION = "1.31.2";
const PROGRAMS = {
  "darwin-arm64": ["-1.31.2_Darwin_arm64.zip", "40528f7f616fcbf91207cd48c8fc023d213f6d86c0cbf1f748732803d1880f3d"],
  "darwin-x64": ["-1.31.2_Darwin_x86_64.zip", "1f0dc02eee6c58312dd6c509faee1b5c32f0596568af1bf51f1b034e7a88a65b"],
  "linux-arm64": ["_1.31.2_Linux_arm64.tar.gz", "f8bd47e7ea866863489cad588fbaf2f31f42e5821f7a03f009b3769f05801cb1"],
  "linux-x64": ["_1.31.2_Linux_x86_64.tar.gz", "3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f"],
  "win32-arm64": ["_1.31.2_Windows_arm64.zip", "8780a17453c63af757917a694cbbb50b943db89cc3f1b07e6fd62c1ff8e6963b"],
  "win32-x64": ["_1.31.2_Windows_x86_64.zip", "a658baa4d7e55020aef6ca17bd9ff9faa1582671266b36f58c52db0ac8e785a1"],
};

const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const run = (program, args) => {
  const { status, error } = spawnSync(program, args, { stdio: "inherit" });
  if (error || status !== 0) throw error ?? new Error(`${program} stopped with ${status}`);
};

async function takeCopy([address, sum], to) {
  const reply = await fetch(address);
  if (!reply.ok) throw new Error(`The copy could not be loaded: ${reply.status}`);
  await pipeline(Readable.fromWeb(reply.body), createWriteStream(to));
  const found = createHash("sha256");
  await pipeline(createReadStream(to), found);
  if (found.digest("hex") !== sum) throw new Error("The copy is not the one expected");
}

const name = process.argv[2] ?? "chhattisgarh";
if (!Object.hasOwn(MAPS, name)) stop(`There is no map "${name}". Choose one of: ${Object.keys(MAPS).join(", ")}`);
const folder = fileURLToPath(new URL("../.data/map", import.meta.url));
const file = join(folder, `${name}.pmtiles`);

mkdirSync(folder, { recursive: true });
cpSync(fileURLToPath(new URL("../apps/web/map", import.meta.url)), folder, { recursive: true });
if (existsSync(file)) {
  console.log(`${file} is there already. Delete it to get a newer one.`);
  process.exit(0);
}

const program = PROGRAMS[`${process.platform}-${process.arch}`];
if (!program)
  stop(`No program for ${process.platform} ${process.arch}. See "Map" in docs/operations/configuration.md.`);
const work = mkdtempSync(join(tmpdir(), "map-"));
const part = `${file}.part`;
try {
  // The map is made each day and kept for about a week.
  let day;
  for (let ago = 1; ago <= 7 && !day; ago++) {
    const date = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
    const reply = await fetch(`${SOURCE}/${date}.pmtiles`, { method: "HEAD" });
    if (reply.ok) day = date;
  }
  if (!day) throw new Error("No map of the last seven days");

  const [ending, sum] = program;
  const reply = await fetch(
    `https://github.com/protomaps/go-pmtiles/releases/download/v${VERSION}/go-pmtiles${ending}`,
  );
  if (!reply.ok) throw new Error(`The program could not be loaded: ${reply.status}`);
  const packed = Buffer.from(await reply.arrayBuffer());
  if (createHash("sha256").update(packed).digest("hex") !== sum) throw new Error("The program is not the one expected");
  const archive = join(work, ending.endsWith(".zip") ? "program.zip" : "program.tar.gz");
  writeFileSync(archive, packed);
  // The tar of Windows opens a zip too. Another one that comes first in the path may not.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
  if (process.platform === "darwin") run("unzip", ["-q", archive, "-d", work]);
  else run(tar, ["-xf", archive, "-C", work]);

  console.log(`Loading the map of ${day}, ${MAPS[name].size}`);
  const cut = join(work, process.platform === "win32" ? "pmtiles.exe" : "pmtiles");
  run(cut, ["extract", `${SOURCE}/${day}.pmtiles`, part, `--bbox=${MAPS[name].box}`, "--maxzoom=15"]);
  run(cut, ["verify", part]);
  renameSync(part, file);
  console.log(`${file}, ${Math.round(statSync(file).size / 1e6)} MB. The site shows it when it is opened again.`);
} catch (error) {
  console.error(error.message);
  try {
    if (!COPIES[name]) throw new Error("There is no copy of this map. Try again later.");
    console.log("Loading the copy of our release");
    await takeCopy(COPIES[name], part);
    renameSync(part, file);
    console.log(`${file} is there. The site shows it when it is opened again.`);
  } catch (second) {
    rmSync(part, { force: true });
    console.error(second.message);
    process.exitCode = 1;
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
