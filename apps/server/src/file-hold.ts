import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

/** Both lie at the top of the files folder. */
export const HELD = ".removed";
export const MARKER = ".backup-running";
const BEAT = 30_000;
/** A backup that stopped without a word holds nothing back after this. */
export const STALE = 5 * 60_000;

/**
 * While a backup runs, a removed file is only set aside. Its place is free at once, nobody waits,
 * and the backup still finds it. The backup deletes what was set aside when it ends.
 */
export async function removeOrHold(root: string, path: string): Promise<void> {
  const marker = await stat(join(root, MARKER)).catch(() => null);
  if (marker && Date.now() - marker.mtimeMs < STALE) {
    const aside = join(root, HELD, randomUUID(), relative(root, path));
    const moved = await mkdir(dirname(aside), { recursive: true })
      .then(() => rename(path, aside))
      .then(
        () => true,
        () => false,
      );
    if (moved) return;
  }
  await rm(path, { recursive: true, force: true });
}

const purge = (root: string) => rm(join(root, HELD), { recursive: true, force: true, maxRetries: 3 });

/** Only one backup may call this at a time. The result lets the removals happen again. */
export async function holdFiles(root: string): Promise<() => Promise<void>> {
  const marker = join(root, MARKER);
  await mkdir(root, { recursive: true });
  // Left by a run that stopped.
  await purge(root);
  await writeFile(marker, "");
  const beat = setInterval(() => void utimes(marker, new Date(), new Date()).catch(console.error), BEAT);
  return async () => {
    clearInterval(beat);
    await rm(marker, { force: true });
    await purge(root);
  };
}
