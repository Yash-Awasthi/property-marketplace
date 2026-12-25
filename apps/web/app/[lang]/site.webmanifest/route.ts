import { COPY } from "@/lib/copy";
import { isLanguage, LOCALE, SITE_NAME } from "@/lib/site";
import { pick } from "@/lib/text";

/** What a phone needs to put the site on its home screen. One for each language, so it opens in the reader's own. */
export async function GET(_request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLanguage(lang)) return new Response(null, { status: 404 });
  const t = pick(lang);
  const icon = (name: string, sizes: string, purpose = "any") => ({
    src: `/icons/${name}.png`,
    sizes,
    type: "image/png",
    purpose,
  });
  const manifest = {
    // The same app in both languages: a change of language is no second one on the home screen.
    id: "/",
    name: `${SITE_NAME}: ${COPY[lang].title}`,
    short_name: SITE_NAME,
    description: COPY[lang].description,
    lang: LOCALE[lang],
    dir: "ltr",
    start_url: `/${lang}?from=home`,
    scope: "/",
    display: "standalone",
    background_color: "#dcebef",
    theme_color: "#dcebef",
    categories: ["business", "lifestyle"],
    icons: [icon("icon-192", "192x192"), icon("icon-512", "512x512"), icon("maskable-512", "512x512", "maskable")],
    shortcuts: [
      { name: t("Search", "खोजें"), url: `/${lang}/search` },
      { name: t("Saved", "सहेजी हुई"), url: `/${lang}/account/saved` },
      { name: t("Messages", "संदेश"), url: `/${lang}/account/messages` },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=86400" },
  });
}
