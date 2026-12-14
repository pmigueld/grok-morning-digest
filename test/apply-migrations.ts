import { env } from "cloudflare:test";
import m0001 from "../migrations/0001_init.sql";
import m0002 from "../migrations/0002_perf_indexes.sql";

async function runSql(sql: string) {
  const statements = sql
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  for (const statement of statements) {
    await env.DB.prepare(statement).run();
  }
}

await runSql(m0001);

const hasItemCount = await env.DB.prepare(
  "SELECT 1 AS ok FROM pragma_table_info('digests') WHERE name = 'item_count'",
).first();
if (!hasItemCount) {
  await runSql(m0002);
}
