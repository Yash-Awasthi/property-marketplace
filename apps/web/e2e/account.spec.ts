import { expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf } from "./people";
import { endFreshCheck, forgetAddress, startFreshCheck } from "./stack";

const LANGUAGES = ["en", "hi"] as const;
const PATHS = [
  "/list",
  "/account",
  "/account/offers",
  "/account/messages",
  "/account/visits",
  "/account/saved",
  "/account/requests",
  "/account/reports",
  "/account/experts",
  "/account/settings",
];

for (const lang of LANGUAGES) {
  test(`owner screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({
      ...contextOptions,
      isMobile,
      viewport,
      userAgent,
      storageState: stateOf("owner"),
    });
    const page = await context.newPage();
    const faults: string[] = [];
    for (const path of PATHS) {
      faults.push(...(await inspect(page, `/${lang}${path}`)));
      if (process.env.PICTURES) {
        const name = `${lang}${path}`.replace(/\W+/g, "-");
        await page.screenshot({ path: `test-results/pictures/${isMobile ? "phone" : "desktop"}-${name}.png` });
      }
    }
    expect(faults).toEqual([]);
    await context.close();
  });
}

test("a nominee is saved, shown again and removed", async ({ page }) => {
  // A person of its own, because the phone and the desktop run at the same time.
  await signIn(page, newPhone(), "Names a Nominee");
  await page.goto("/en/account/settings");
  await startFreshCheck(page);
  await page.getByLabel("Nominee’s name").fill("Asha");
  await page.getByLabel("Relation to you").fill("Sister");
  await page.getByLabel("Their mobile number or email").fill("9222222222");
  await page.getByRole("button", { name: "Save the nominee" }).click();
  await expect(page.getByRole("button", { name: "Change the nominee" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Their mobile number or email")).toHaveValue("+919222222222");
  // One tap says what to do and removes nothing. Held for a moment, it does.
  const remove = page.getByRole("button", { name: "Remove the nominee" });
  await remove.click();
  await expect(page.getByText("Keep it pressed to confirm")).toBeVisible();
  await expect(remove).toBeEnabled();
  await remove.click({ delay: 750 });
  await expect(remove).toHaveAttribute("data-work", "gone");
  await expect(page.getByRole("button", { name: "Save the nominee" })).toBeVisible();
});

const WORDS = {
  en: {
    send: "Send me a code",
    code: "Code",
    confirm: "Confirm",
    contact: "New mobile number or email",
    ask: "Send a code",
    confirmContact: "Confirm the new contact",
    takeBack: "Do not change",
    stopTitle: "The change is stopped",
    stop: "Stop the change",
    notices: "Language of notices",
    save: "Save",
    saved: "Saved.",
    identity: "Identity card",
    waiting: "Waiting",
    news: "Tell me about new services",
    notAnswered: "You have not answered yet",
    yes: "Yes",
    no: "No",
    right: "The right value",
    correct: "Ask for the correction",
    answerBy: "We answer by",
    copy: "Ask for a copy",
    download: "Download the copy",
    leftOut: "Not in the file:",
    kept: "Kept, and why",
    read: "I have read what is erased and what is kept.",
    remove: "Delete my account",
    deleted: "Your account will be deleted on",
  },
  hi: {
    send: "मुझे कोड भेजें",
    code: "कोड",
    confirm: "पुष्टि करें",
    contact: "नया मोबाइल नंबर या ईमेल",
    ask: "कोड भेजें",
    confirmContact: "नए संपर्क की पुष्टि करें",
    takeBack: "बदलाव रोकें",
    stopTitle: "बदलाव रोक दिया गया",
    stop: "बदलाव रोकें",
    notices: "सूचनाओं की भाषा",
    save: "सहेजें",
    saved: "सहेजा गया।",
    identity: "पहचान पत्र",
    waiting: "बाकी",
    news: "नई सेवाओं के बारे में बताएँ",
    notAnswered: "आपने अभी जवाब नहीं दिया है",
    yes: "हाँ",
    no: "नहीं",
    right: "सही जानकारी",
    correct: "सुधार माँगें",
    answerBy: "जवाब इस तारीख तक",
    copy: "प्रति माँगें",
    download: "प्रति डाउनलोड करें",
    leftOut: "फ़ाइल में ये नहीं हैं:",
    kept: "क्या रहता है, और क्यों",
    read: "क्या मिटेगा और क्या रहेगा, मैंने पढ़ लिया है।",
    remove: "मेरा खाता मिटाएँ",
    deleted: "आपका खाता इस समय मिटेगा:",
  },
} as const;

/** A white dot, enough to pass as a picture of a card. */
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

const lastText = async (page: Page, to: string): Promise<string> =>
  (await (await page.request.get(`/v1/dev/last-text?to=${encodeURIComponent(to)}`)).json()).text;
const codeIn = async (page: Page, to: string) => /\b\d{6}\b/.exec(await lastText(page, to))![0];

const newPhone = () =>
  `9${Math.floor(Math.random() * 1e9)
    .toString()
    .padStart(9, "0")}`;

async function signIn(page: Page, phone: string, name?: string) {
  await forgetAddress();
  await page.goto("/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(phone);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  await page.getByLabel(/code/i).fill(await codeIn(page, phone));
  if (name) {
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("I am 18 or over.").check();
    await page.getByRole("button", { name: "Create my account" }).click();
  }
  await page.waitForURL((url) => url.pathname === "/en/account");
}

async function confirmFresh(page: Page, lang: keyof typeof WORDS, phone: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: WORDS[lang].send }).click();
  const code = dialog.getByLabel(WORDS[lang].code, { exact: true });
  await expect(code).toBeVisible();
  await code.fill(await codeIn(page, phone));
  await dialog.getByRole("button", { name: WORDS[lang].confirm, exact: true }).click();
  await expect(dialog).toBeHidden();
}

for (const lang of LANGUAGES) {
  test(`every right of an account works from the settings, ${lang}`, async ({ page }) => {
    test.setTimeout(240_000);
    const words = WORDS[lang];
    // A new person each time, because the last step deletes the account.
    const phone = newPhone();
    const email = `rights-${phone}@example.com`;
    await signIn(page, phone, "Rights Person");
    await page.goto(`/${lang}/account/settings`);

    await endFreshCheck(page);
    await page.getByLabel(words.contact).fill(email);
    await page.getByRole("button", { name: words.ask, exact: true }).click();
    await confirmFresh(page, lang, phone);
    const confirmContact = page.getByRole("button", { name: words.confirmContact });
    // After many new numbers from one address the browser first works out a small task.
    await expect(confirmContact).toBeVisible({ timeout: 30_000 });
    await page
      .locator("#contacts")
      .getByLabel(words.code, { exact: true })
      .fill(await codeIn(page, email));
    await confirmContact.click();
    await expect(page.getByRole("button", { name: words.takeBack })).toBeVisible();
    const link = /\/(?:en|hi)\/stop-change\/(\S+)/.exec(await lastText(page, phone))!;

    await page.getByLabel(words.notices).selectOption("hi");
    await page.getByRole("button", { name: words.save, exact: true }).click();
    await expect(page.getByText(words.saved)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(words.notices)).toHaveValue("hi");

    await page.getByLabel(words.identity).setInputFiles({ name: "card.png", mimeType: "image/png", buffer: PICTURE });
    await expect(page.locator("#identity").getByText(words.waiting, { exact: true })).toBeVisible();

    const news = page.getByRole("group", { name: words.news });
    await expect(news).toContainText(words.notAnswered);
    await news.getByText(words.no, { exact: true }).click();
    await expect(news).not.toContainText(words.notAnswered);
    await news.getByText(words.yes, { exact: true }).click();
    await expect(news.getByRole("radio", { name: words.yes, exact: true })).toBeChecked();
    await page.reload();
    await expect(news.getByRole("radio", { name: words.yes, exact: true })).toBeChecked();

    await page.getByLabel(words.right).fill("Sunita Verma");
    await page.getByRole("button", { name: words.correct }).click();
    await expect(page.locator("#data")).toContainText(words.answerBy);

    await page.getByRole("button", { name: words.copy }).click();
    const download = page.getByRole("button", { name: words.download });
    await expect(download).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(words.leftOut)).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    expect(file.suggestedFilename()).toBe("my-data.json");

    // The link that the old number got, opened without a session.
    await page.context().clearCookies();
    await page.goto(`/${lang}/stop-change/${link[1]}`);
    await page.getByRole("button", { name: words.stop }).click();
    await expect(page.getByRole("heading", { name: words.stopTitle })).toBeVisible();

    await signIn(page, phone);
    await page.goto(`/${lang}/account/settings`);
    await expect(page.getByRole("button", { name: words.takeBack })).toHaveCount(0);
    await expect(page.getByText(words.kept)).toBeVisible();
    await endFreshCheck(page);
    await page.getByLabel(words.read).check();
    await page.getByRole("button", { name: words.remove }).click();
    await confirmFresh(page, lang, phone);
    await expect(page.getByText(words.deleted)).toBeVisible();
  });
}
