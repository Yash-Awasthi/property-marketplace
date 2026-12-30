import type { FastifyInstance } from "fastify";
import { blocks } from "./identity/blocks.ts";
import { consents } from "./identity/consents.ts";
import { contacts } from "./identity/contacts.ts";
import { deletion } from "./identity/deletion.ts";
import { dataExport } from "./identity/export.ts";
import { fresh } from "./identity/fresh.ts";
import { nominee } from "./identity/nominee.ts";
import { notices } from "./identity/notices.ts";
import { profile } from "./identity/profile.ts";
import { sessions } from "./identity/sessions.ts";
import { signIn } from "./identity/sign-in.ts";
import { whatsApp } from "./identity/whatsapp.ts";

export { CODE_TEXT } from "./identity/codes.ts";
export { PURPOSES } from "./identity/consents.ts";
export { markTold, tellOld } from "./identity/contacts.ts";
export { freshUntil } from "./identity/fresh.ts";
export { checkName } from "./identity/profile.ts";
export { accountOf, browserKnows, contact, ownContact, ownHashes, startSession } from "./identity/shared.ts";

export async function identity(app: FastifyInstance) {
  signIn(app);
  fresh(app);
  sessions(app);
  profile(app);
  contacts(app);
  consents(app);
  dataExport(app);
  nominee(app);
  notices(app);
  deletion(app);
  blocks(app);
  whatsApp(app);
}
