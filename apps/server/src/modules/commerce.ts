import type { FastifyInstance } from "fastify";
import { campaigns } from "./commerce/campaigns.ts";
import { features } from "./commerce/features.ts";
import { landRecord } from "./commerce/land-record.ts";
import { payments } from "./commerce/payments.ts";
import { plans } from "./commerce/plans.ts";
import { professionals } from "./commerce/professionals.ts";
import { push } from "./commerce/push.ts";
import { trustReport } from "./commerce/trust-report.ts";

export { pickAdvert } from "./commerce/campaigns.ts";
export { isOn } from "./commerce/features.ts";

export async function commerce(app: FastifyInstance) {
  features(app);
  plans(app);
  payments(app);
  campaigns(app);
  professionals(app);
  landRecord(app);
  trustReport(app);
  push(app);
}
