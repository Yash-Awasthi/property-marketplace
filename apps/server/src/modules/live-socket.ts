import type { FastifyInstance } from "fastify";
import pg from "pg";
import type { WebSocket } from "ws";
import { z } from "zod";
import { asAccount, now } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { languageOf, limit, type Person } from "../http.ts";
import type { LiveEvent } from "../live.ts";
import { settings } from "../settings.ts";
import { markRead, messageInput, saveMessage } from "./conversations.ts";

const incoming = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message.send"), conversationId: z.uuid(), message: messageInput }),
  z.object({ type: z.literal("conversation.read"), conversationId: z.uuid(), sequence: z.int().min(0) }),
  z.object({ type: z.literal("property.watch"), propertyId: z.uuid() }),
  /** Lets two browsers find each other during an answered or ringing call. */
  z.object({ type: z.literal("call.signal"), callId: z.uuid(), signal: z.record(z.string(), z.unknown()) }),
]);

interface Connection {
  socket: WebSocket;
  person: Person | null;
  watching: string | null;
  alive: boolean;
}

const PING_MS = 25_000;
const BUFFER_LIMIT = 1_000_000;

export async function liveSocket(app: FastifyInstance) {
  const { db } = app;
  const open = new Set<Connection>();

  const send = (connection: Connection, data: unknown) => {
    if (connection.socket.readyState !== connection.socket.OPEN) return;
    // A browser that stopped reading would fill memory. It reconnects and catches up.
    if (connection.socket.bufferedAmount > BUFFER_LIMIT) connection.socket.terminate();
    else connection.socket.send(JSON.stringify(data));
  };

  function deliver(event: LiveEvent | { type: "call.signal"; to: string[]; data: unknown }) {
    for (const connection of open) {
      if (event.type === "offer.changed") {
        if (connection.watching === event.property) send(connection, event);
      } else if (event.type === "session.ended") {
        if (connection.person?.sessionId === event.session) {
          send(connection, { type: event.type });
          connection.socket.close(4401, "session ended");
        }
      } else if (connection.person && event.to.includes(connection.person.id)) {
        send(connection, { type: event.type, data: event.data });
      }
    }
  }

  // One connection listens for changes made by every server process.
  let listener: pg.Client | undefined;
  let stopped = false;
  async function listen() {
    const client = new pg.Client({ connectionString: env.DATABASE_URL, keepAlive: true });
    client.on("notification", ({ payload }) => payload && deliver(JSON.parse(payload)));
    client.on("error", () => client.end().catch(() => {}));
    client.on("end", () => {
      listener = undefined;
      if (stopped) return;
      // Events were missed, so browsers must reconnect and ask for what is new.
      for (const connection of open) connection.socket.close(1012, "restart");
      setTimeout(() => !stopped && listen().catch(() => {}), 1000).unref();
    });
    await client.connect();
    await client.query("listen live");
    listener = client;
  }
  await listen();

  const timer = setInterval(async () => {
    for (const connection of open) {
      if (!connection.alive) connection.socket.terminate();
      connection.alive = false;
      connection.socket.ping();
    }
    const sessions = [...open].flatMap((connection) => connection.person?.sessionId ?? []);
    if (!sessions.length) return;
    const valid = await db
      .selectFrom("session")
      .innerJoin("account", "account.id", "session.accountId")
      .where("session.id", "in", sessions)
      .where("session.revokedAt", "is", null)
      .where("session.expiresAt", ">", now)
      .where("account.status", "in", ["active", "restricted"])
      .select("session.id")
      .execute()
      .catch(() => null);
    if (!valid) return;
    const good = new Set(valid.map((row) => row.id));
    for (const session of sessions) if (!good.has(session)) deliver({ type: "session.ended", session });
  }, PING_MS);

  app.addHook("onClose", async () => {
    stopped = true;
    clearInterval(timer);
    for (const connection of open) connection.socket.close(1001, "restart");
    await listener?.end();
  });

  app.get("/live", { websocket: true }, (socket, request) => {
    const connection: Connection = { socket, person: request.person, watching: null, alive: true };
    open.add(connection);
    socket.on("close", () => open.delete(connection));
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => {
      connection.alive = true;
    });
    socket.on("message", async (raw) => {
      connection.alive = true;
      let id: string | undefined;
      try {
        const event = incoming.parse(JSON.parse(raw.toString()));
        if (event.type === "property.watch") {
          connection.watching = event.propertyId;
          return;
        }
        const { person } = connection;
        if (!person) throw new AppError("SIGN_IN");
        if (event.type === "message.send") {
          id = event.message.id;
          await limit(db, `message:${person.id}`, settings.messagesPerMinute, 60);
          const saved = await asAccount(db, person.id, (trx) =>
            saveMessage(trx, person, event.conversationId, event.message),
          );
          send(connection, { type: "message.saved", data: { conversationId: event.conversationId, ...saved } });
        } else if (event.type === "conversation.read") {
          await asAccount(db, person.id, (trx) => markRead(trx, person, event.conversationId, event.sequence));
        } else {
          await limit(db, `signal:${person.id}`, 600, 60);
          await passSignal(person, event.callId, event.signal);
        }
      } catch (error) {
        const known =
          error instanceof AppError
            ? error
            : new AppError(error instanceof z.ZodError || error instanceof SyntaxError ? "BAD_REQUEST" : "SERVER");
        if (known.status >= 500) request.log.error({ err: error }, "live event failed");
        send(connection, {
          type: "error",
          data: { id, code: known.code, message: known.text(languageOf(request)), ...known.extra },
        });
      }
    });
    send(connection, { type: "ready", data: { signedIn: Boolean(request.person) } });
    if (request.person) showRinging(connection, request.person).catch(() => {});
  });

  /** A call can start in the moment before this browser was connected. */
  async function showRinging(connection: Connection, person: Person) {
    const calls = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("callRecord")
        .innerJoin("conversation", "conversation.id", "callRecord.conversationId")
        .innerJoin("account", "account.id", "callRecord.startedBy")
        .where((eb) => eb.or([eb("conversation.buyerId", "=", person.id), eb("conversation.sellerId", "=", person.id)]))
        .where("callRecord.outcome", "=", "ringing")
        .where("callRecord.endedAt", "is", null)
        .where("callRecord.startedBy", "!=", person.id)
        .select([
          "callRecord.id as callId",
          "callRecord.conversationId",
          "callRecord.medium",
          "callRecord.outcome",
          "callRecord.startedBy as from",
          "account.displayName as name",
        ])
        .execute(),
    );
    for (const data of calls) send(connection, { type: "call.changed", data });
  }

  async function passSignal(person: Person, callId: string, signal: Record<string, unknown>) {
    const other = await asAccount(db, person.id, async (trx) => {
      const call = await trx
        .selectFrom("callRecord")
        .innerJoin("conversation", "conversation.id", "callRecord.conversationId")
        .where("callRecord.id", "=", callId)
        .where("callRecord.endedAt", "is", null)
        .select(["conversation.buyerId", "conversation.sellerId"])
        .executeTakeFirst();
      if (!call) throw new AppError("NOT_FOUND");
      if (person.id !== call.buyerId && person.id !== call.sellerId) throw new AppError("NOT_FOUND");
      return person.id === call.buyerId ? call.sellerId : call.buyerId;
    });
    // Connection details can pass 8,000 bytes, so they are split and joined again by the browser.
    const text = JSON.stringify(signal);
    const size = 3000;
    const parts = Math.ceil(text.length / size);
    const batch = crypto.randomUUID();
    for (let part = 0; part < parts; part++) {
      const payload = JSON.stringify({
        type: "call.signal",
        to: [other],
        data: { callId, batch, part, parts, text: text.slice(part * size, (part + 1) * size) },
      });
      await db.selectNoFrom((eb) => eb.fn("pg_notify", [eb.val("live"), eb.val(payload)]).as("sent")).execute();
    }
  }
}
