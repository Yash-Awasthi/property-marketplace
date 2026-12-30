import type { IconName } from "./icon-names";

const FILE = "/icons/ui-1.svg";

/** Decoration beside words. A control with an icon alone needs a name of its own. */
export function Icon({ name, size }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" aria-hidden="true" {...(size && { style: { width: size, height: size } })}>
      <use href={`${FILE}#${name}`} />
    </svg>
  );
}

const TYPES: Record<string, IconName> = {
  home: "house",
  house: "house",
  flat: "building-apartment",
  building: "buildings",
  commercial_unit: "storefront",
  shop: "storefront",
  office: "building-office",
  plot: "polygon",
  farmland: "plant",
  project: "crane",
  pg: "bed",
};

export const typeIcon = (type: string): IconName => TYPES[type] ?? "house";
