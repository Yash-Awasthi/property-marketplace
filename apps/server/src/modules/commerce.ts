import type { FastifyInstance } from "fastify";
import { campaigns } from "./commerce/campaigns.ts";
import { features } from "./commerce/features.ts";
import { landRecord } from "./commerce/land-record.ts";
import { listingFees } from "./commerce/listing-fees.ts";
import { localAdvertRoutes } from "./commerce/local-adverts.ts";
import { payments } from "./commerce/payments.ts";
import { plans } from "./commerce/plans.ts";
import { professionals } from "./commerce/professionals.ts";
import { push } from "./commerce/push.ts";
import { trustReport } from "./commerce/trust-report.ts";

export { isOn } from "./commerce/features.ts";
export { MESSAGE as REFERRAL_TEXT } from "./commerce/professionals.ts";

export async function commerce(app: FastifyInstance) {
  features(app);
  plans(app);
  payments(app);
  listingFees(app);
  campaigns(app);
  localAdvertRoutes(app);
  professionals(app);
  landRecord(app);
  trustReport(app);
  push(app);
}
