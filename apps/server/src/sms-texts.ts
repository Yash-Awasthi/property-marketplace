import { urgentText } from "./clock/complaints.ts";
import { attentionText } from "./clock/on-call.ts";
import { MESSAGE as REFERRAL_TEXT } from "./modules/commerce/professionals.ts";
import { CODE_TEXT } from "./modules/identity/codes.ts";
import { ownerText } from "./modules/offers/authority.ts";
import { inviteText } from "./modules/organisations/invites.ts";
import { smsNeeded } from "./sms-kinds.ts";
import { noticeText } from "./templates.ts";

/** How the SMS sender marks what changes from one message to the next. */
const VAR = "{#var#}";

function textsOf(kind: string, language: "en" | "hi"): string[] {
  if (kind === "sign_in_code") return [CODE_TEXT[language](VAR)];
  // A broker whose name has no letters gets the second.
  if (kind === "broker_request") return [VAR, ""].map((name) => ownerText(language, name, VAR, false));
  if (kind === "office_invited") return [inviteText(VAR, false, language === "hi")];
  if (kind === "referral_request") return [REFERRAL_TEXT[language](VAR)];
  if (kind === "contact_changing") return [`${noticeText(kind, language)} ${VAR}`];
  if (kind === "alert") return [urgentText(VAR), attentionText(VAR)];
  return [noticeText(kind, language)];
}

/** Every text that has to be registered with the SMS sender, each with its name in SMS_TEMPLATES. */
export function smsTexts(byEmail: readonly string[], alertContact?: string): [name: string, text: string][] {
  return smsNeeded(byEmail, alertContact).flatMap((name) => {
    const kind = name.replace(/_hi$/, "");
    return textsOf(kind, kind === name ? "en" : "hi").map((text): [string, string] => [name, text]);
  });
}
