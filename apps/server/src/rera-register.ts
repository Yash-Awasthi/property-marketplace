import { z } from "zod";
import { asSystem } from "./acting.ts";
import { type Db, sql } from "./db.ts";
import { withinTime } from "./identity-supplier.ts";
import { switches } from "./settings.ts";
import { rulesFor } from "./state-rules.ts";

type Kind = "agent" | "project";

/** The register of one state, through a way its owner allows. There is none yet, and nothing reads a website. */
export interface StateRegister {
  stateCode: string;
  find(kind: Kind, number: string, signal: AbortSignal): Promise<unknown>;
}

const seen = z.object({
  found: z.boolean(),
  holder: z.string().max(200).nullable(),
  validTo: z.iso.date().nullable(),
  copy: z.record(z.string(), z.unknown()).refine((copy) => JSON.stringify(copy).length <= 20_000),
});

const registers = new Map<string, StateRegister>();
export const useRegister = (register: StateRegister) => registers.set(register.stateCode, register);

/** Numbers that were looked at less than a day ago are left out, so a run can go on where the last one stopped. */
const inUse = (stateCode: string) => sql<{ kind: Kind; number: string }>`
  with offered as (
    select o.id, o.seller_id, o.organisation_id, o.seller_role, p.type, p.details
    from offer o join property p on p.id = o.property_id
    where p.state_code = ${stateCode} and o.status in ('checking', 'live', 'paused')),
  numbers as (
    select 'agent' as kind, v.reference as number from verification v join offered o
      on (v.organisation_id is null and v.account_id = o.seller_id) or v.organisation_id = o.organisation_id
    where o.seller_role = 'broker' and v.kind = 'rera_agent' and v.result in ('pending', 'passed')
      and v.revoked_at is null and coalesce(v.expires_at > now(), true)
    union
    select 'project', r.number from project_registration r join offered o on o.id = r.offer_id
    union
    select 'project', details -> 'identity' ->> 'reraNumber' from offered where type = 'project')
  select kind, number from numbers n
  where number is not null and not exists (select 1 from register_look l
    where l.kind = n.kind and l.state_code = ${stateCode} and l.number = n.number
      and l.looked_at > now() - interval '20 hours')
  limit 100`;

export async function lookAtRegisters(db: Db): Promise<void> {
  if (!switches.registers) return;
  for (const register of registers.values()) {
    const { stateCode } = register;
    const rules = await asSystem(() => db.transaction().execute((trx) => rulesFor(trx, stateCode)));
    if (!rules?.rules.registerLook) continue;
    const { rows } = await asSystem(() => inUse(stateCode).execute(db));
    let faults = 0;
    for (const { kind, number } of rows) {
      // A register that does not answer is left until the next run.
      if (faults >= 3) break;
      const answer = seen.safeParse(
        await withinTime((signal) => register.find(kind, number, signal)).catch(() => null),
      );
      if (!answer.success) {
        faults += 1;
        continue;
      }
      faults = 0;
      const { found, holder, validTo, copy } = answer.data;
      await asSystem(() =>
        db
          .insertInto("registerLook")
          .values({ kind, stateCode, number, found, holder, validTo, copy: JSON.stringify(copy) })
          .execute(),
      );
    }
  }
}
