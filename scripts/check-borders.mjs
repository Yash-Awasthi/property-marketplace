import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apps = readdirSync(join(root, "apps"));
const sources = apps.flatMap((app) =>
  ["src", "app", "components", "lib"].flatMap((folder) => files(`apps/${app}/${folder}`)),
);

function files(folder) {
  try {
    return readdirSync(join(root, folder), { recursive: true })
      .map((name) => `${folder}/${name.replaceAll("\\", "/")}`)
      .filter((name) => /\.[cm]?[jt]sx?$/.test(name));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

/** A folder of parts that only its own files and the main file beside it may import. */
const closed = /^apps\/server\/src\/(modules\/[^/]+|clock)(?=\/)/;
const imports = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"'\n]+)["']/g;
const problems = [];

for (const file of sources) {
  const text = readFileSync(join(root, file), "utf8");
  for (const match of text.matchAll(imports)) {
    const name = match[1];
    let target;
    if (name.startsWith(".")) target = posix.join(posix.dirname(file), name);
    else if (name.startsWith("@/")) target = posix.join(file.split("/", 2).join("/"), name.slice(2));
    else continue;

    const line = text.slice(0, match.index).split("\n").length;
    const parts = closed.exec(target)?.[0];
    if (parts && !file.startsWith(`${parts}/`) && file !== `${parts}.ts`)
      problems.push(`${file}:${line} imports ${target}; use ${parts}.ts`);
    if (/\/(test|tests|e2e)(\/|$)/.test(target)) problems.push(`${file}:${line} imports from a test: ${target}`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Module borders hold in ${sources.length} files.`);
