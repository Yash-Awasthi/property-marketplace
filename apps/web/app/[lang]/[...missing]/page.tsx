import { notFound } from "next/navigation";

/** Unknown addresses under a language get the not-found page in that language. */
export default function Missing() {
  notFound();
}
