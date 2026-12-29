/**
 * Ephemeral table list so phones can see matches without typing a code.
 * Gameplay itself never goes through here — only "a table named X exists".
 * Rows die in seconds. No accounts, no personal data.
 */
import { z } from "zod";
import { getSql, type Sql } from "@/lib/db";

const CODE = z.string().regex(/^[A-Z2-9]{4}$/);
const upSchema = z.object({
  op: z.literal("up"),
  code: CODE,
  name: z.string().max(18),
  snack: z.number().int().min(0).max(5),
  players: z.number().int().min(1).max(6),
  max: z.number().int().min(2).max(6),
});
const downSchema = z.object({ op: z.literal("down"), code: CODE });
const postSchema = z.discriminatedUnion("op", [upSchema, downSchema]);

const TTL = 8;

const globalRef = globalThis as typeof globalThis & {
  __beaconSchemaPromise__?: Promise<void>;
};

function ensure(sql: Sql): Promise<void> {
  globalRef.__beaconSchemaPromise__ ??= sql
    .query(
      `CREATE TABLE IF NOT EXISTS rang_beacons (
         code TEXT PRIMARY KEY,
         name TEXT NOT NULL,
         snack INT NOT NULL,
         players INT NOT NULL,
         max_players INT NOT NULL,
         last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    )
    .then(() => undefined)
    .catch((err) => {
      globalRef.__beaconSchemaPromise__ = undefined;
      throw err;
    });
  return globalRef.__beaconSchemaPromise__;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export interface BeaconRow {
  code: string;
  name: string;
  snack: number;
  players: number;
  max: number;
}

export async function handleBeacons(request: Request): Promise<Response> {
  try {
    const sql = await getSql();
    await ensure(sql);
    if (request.method === "GET") {
      await sql.query(`DELETE FROM rang_beacons WHERE last_seen < now() - make_interval(secs => $1)`, [
        TTL * 3,
      ]);
      const rows = await sql.query<{
        code: string;
        name: string;
        snack: number;
        players: number;
        max_players: number;
      }>(
        `SELECT code, name, snack, players, max_players FROM rang_beacons
         WHERE last_seen > now() - make_interval(secs => $1)
         ORDER BY last_seen DESC LIMIT 24`,
        [TTL],
      );
      const tables: BeaconRow[] = rows.map((r) => ({
        code: r.code,
        name: r.name,
        snack: r.snack,
        players: r.players,
        max: r.max_players,
      }));
      return json({ tables });
    }
    if (request.method === "POST") {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid JSON" }, 400);
      }
      const parsed = postSchema.safeParse(body);
      if (!parsed.success) return json({ error: "invalid request" }, 400);
      const msg = parsed.data;
      if (msg.op === "down") {
        await sql.query(`DELETE FROM rang_beacons WHERE code = $1`, [msg.code]);
        return json({ ok: true });
      }
      const name = msg.name.replace(/[^\w .'-]/g, "").trim().slice(0, 18) || "Table";
      await sql.query(
        `INSERT INTO rang_beacons (code, name, snack, players, max_players, last_seen)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           snack = EXCLUDED.snack,
           players = EXCLUDED.players,
           max_players = EXCLUDED.max_players,
           last_seen = now()`,
        [msg.code, name, msg.snack, msg.players, msg.max],
      );
      return json({ ok: true });
    }
    return json({ error: "method not allowed" }, 405);
  } catch (error) {
    console.error("[beacons]", error);
    return json({ error: "beacon failed" }, 500);
  }
}
