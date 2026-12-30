/** A label on the map: the middle of its lower edge, and its size, in pixels. */
export interface Label {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GAP = 4;

/** How far up (negative) or down each label must go so that none covers another. */
export function apart(labels: Label[]): number[] {
  const moves = labels.map(() => 0);
  const placed: Label[] = [];
  const order = labels.map((_, index) => index).sort((a, b) => labels[b]!.y - labels[a]!.y);
  for (const index of order) {
    const label = labels[index]!;
    const beside = placed.filter((other) => Math.abs(other.x - label.x) < (other.width + label.width) / 2 + GAP);
    const clear = (y: number) =>
      beside.every((other) => y <= other.y - other.height - GAP || y - label.height - GAP >= other.y);
    const y = [label.y, ...beside.flatMap((other) => [other.y - other.height - GAP, other.y + label.height + GAP])]
      .filter(clear)
      .sort((a, b) => Math.abs(a - label.y) - Math.abs(b - label.y))[0]!;
    placed.push({ ...label, y });
    moves[index] = y - label.y;
  }
  return moves;
}
