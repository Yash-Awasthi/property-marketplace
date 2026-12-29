import type { Wanted } from "./wanted";

declare module "astro" {
  interface AstroClientDirectives {
    "client:wanted"?: boolean | Wanted;
  }
}
