import { DIRECT } from "./templates.ts";

/** Notices that may go by SMS, each in both languages. Any other kind goes by email while it has no template. */
const NOTICES = [
  ...DIRECT,
  // The question about availability under its earlier name.
  "confirm_available",
  "new_sign_in",
  "passkey_added",
  "code_guessing",
  "data_incident",
  "account_restricted",
  "appeal_open",
  "contact_changing",
  "contact_changed",
  "contact_not_told",
  "deletion_started",
  "deletion_cancelled",
  "visit_completed",
  "visit_no_show",
  "visit_say",
  "visit_disputed",
  // To a lawyer or surveyor, who has no account.
  "referral_request",
];

/** The key in SMS_TEMPLATES: the kind for English, with _hi for Hindi. */
export const templateName = (kind: string, language: string) => (language === "hi" ? `${kind}_hi` : kind);

/** Every SMS the program can send as it is set up, by the name of its registered template. */
export function smsNeeded(byEmail: readonly string[], alertContact?: string): string[] {
  return [
    "sign_in_code",
    "sign_in_code_hi",
    // To a number that may have no account, in words of their own. senders.ts names the notices apart.
    ...["broker_request", "office_invited"]
      .filter((kind) => !byEmail.includes(kind))
      .flatMap((kind) => [kind, templateName(kind, "hi")]),
    ...(alertContact && !alertContact.includes("@") ? ["alert"] : []),
    ...NOTICES.filter((kind) => !byEmail.includes(kind)).flatMap((kind) => [kind, templateName(kind, "hi")]),
  ];
}
