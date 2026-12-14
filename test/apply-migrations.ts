import { env } from "cloudflare:test";
import migration from "../migrations/0001_init.sql";

const statements = migration
  .split(";")
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

for (const statement of statements) {
  await env.DB.prepare(statement).run();
}
