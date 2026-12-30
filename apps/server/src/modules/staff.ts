import type { FastifyInstance } from "fastify";
import { captureCases } from "./offers.ts";
import { access } from "./staff/access.ts";
import { accounts } from "./staff/accounts.ts";
import { approvals } from "./staff/approvals.ts";
import { areas } from "./staff/areas.ts";
import { auditLog } from "./staff/audit.ts";
import { authority } from "./staff/authority.ts";
import { careCases } from "./staff/care.ts";
import { corrections } from "./staff/corrections.ts";
import { dataRequests } from "./staff/data-requests.ts";
import { feedbackDecisions } from "./staff/feedback.ts";
import { figures } from "./staff/figures.ts";
import { heldCases } from "./staff/held-messages.ts";
import { liveVideo } from "./staff/live-video.ts";
import { matches } from "./staff/matches.ts";
import { offers } from "./staff/offers.ts";
import { papers } from "./staff/papers.ts";
import { places } from "./staff/places.ts";
import { queues } from "./staff/queues.ts";
import { roles } from "./staff/roles.ts";
import { signals } from "./staff/signals.ts";
import { stateRuleSets } from "./staff/state-rules.ts";
import { uploads } from "./staff/uploads.ts";
import { verifications } from "./staff/verifications.ts";
import { visits } from "./staff/visits.ts";
import { workspace } from "./staff/workspace.ts";

export { waitingWork } from "./staff/queues.ts";
export { keepEnoughAdmins } from "./staff/roles.ts";
export {
  askSecondPerson,
  refuseAboutReader,
  refuseClaimed,
  staffRoles,
} from "./staff/shared.ts";
export { undoDecision, wasUndone } from "./staff/workspace.ts";

export async function staffModule(app: FastifyInstance) {
  queues(app);
  careCases(app);
  feedbackDecisions(app);
  heldCases(app);
  captureCases(app);
  offers(app);
  matches(app);
  accounts(app);
  roles(app);
  approvals(app);
  verifications(app);
  authority(app);
  papers(app);
  signals(app);
  visits(app);
  corrections(app);
  liveVideo(app);
  dataRequests(app);
  access(app);
  stateRuleSets(app);
  auditLog(app);
  figures(app);
  uploads(app);
  workspace(app);
  places(app);
  areas(app);
}
