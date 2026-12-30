import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import "dotenv/config";
import * as mariadb from "mariadb";

// Builds the schema in a brand-new, EMPTY database (a staging copy, a dev
// machine) from prisma/migrations — the one case plain `prisma migrate
// deploy` can't handle on its own.
//
// Why: 20260911083105_invoicing_phase_1b alters DocumentEvent, a table that
// 20260911090000_billing_ddl creates — but its timestamp sorts it *before*
// billing_ddl, so a from-scratch `migrate deploy` stops on it with "Table
// 'DocumentEvent' doesn't exist" (P3018), after already applying its first
// statements (MySQL DDL isn't transactional). Production never hit this: it
// ran billing_ddl and billing_data on one deploy and phase_1b on a later
// one. Renaming the folder to fix the order was tried once and broke
// production deploys (see commit 5a45f00), since production's
// _prisma_migrations table already records it under this name — so the
// migration files stay exactly as they are, and this script applies them
// in the order that works instead:
//
//   1. everything dated before invoicing_phase_1b, via `migrate deploy` on a
//      temporary copy of prisma/ that holds only those migrations;
//   2. billing_ddl, billing_data, then invoicing_phase_1b, each run with
//      `prisma db execute` and recorded with `migrate resolve --applied`;
//   3. everything else, via a normal `migrate deploy`.
//
// The end state is the same _prisma_migrations history production has, so
// every later deploy (including scripts/deploy.ts's auto-deploy) behaves
// exactly as it does there. Refuses to touch a database that already has
// any tables — never run it against production.
//
// Note the migrations use MariaDB-only syntax (e.g. a literal DEFAULT on a
// TEXT column, which MySQL 8 rejects), so the target must be MariaDB, like
// cPanel's own MySQL databases.
//
// Run with: npm run setup-fresh-database

const REPO_ROOT = path.resolve(__dirname, "..");
const MISORDERED = "20260911083105_invoicing_phase_1b";
const MUST_PRECEDE = ["20260911090000_billing_ddl", "20260911090500_billing_data"];

function prisma(cwd: string, args: string[]) {
  execFileSync("npx", ["prisma", ...args], { cwd, stdio: "inherit", env: process.env });
}

async function assertEmptyDatabase(url: string) {
  const parsed = new URL(url);
  const connection = await mariadb.createConnection({
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ""),
  });
  try {
    const rows = await connection.query(
      "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    const count = Number(rows[0].count);
    if (count > 0) {
      throw new Error(
        `This database already has ${count} table(s). setup-fresh-database only builds an empty database; ` +
          "use `npx prisma migrate deploy` for an existing one.",
      );
    }
  } finally {
    await connection.end();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  await assertEmptyDatabase(url);

  const migrationsDir = path.join(REPO_ROOT, "prisma", "migrations");
  const all = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of [MISORDERED, ...MUST_PRECEDE]) {
    if (!all.includes(name)) throw new Error(`Expected migration ${name} not found in prisma/migrations`);
  }

  // 1. Everything before the misordered migration, from a temporary copy.
  const before = all.filter((name) => name < MISORDERED);
  const work = mkdtempSync(path.join(tmpdir(), "gotka-fresh-db-"));
  try {
    cpSync(path.join(REPO_ROOT, "prisma.config.ts"), path.join(work, "prisma.config.ts"));
    cpSync(path.join(REPO_ROOT, "prisma", "schema.prisma"), path.join(work, "prisma", "schema.prisma"));
    cpSync(path.join(migrationsDir, "migration_lock.toml"), path.join(work, "prisma", "migrations", "migration_lock.toml"));
    for (const name of before) {
      cpSync(path.join(migrationsDir, name), path.join(work, "prisma", "migrations", name), { recursive: true });
    }
    symlinkSync(path.join(REPO_ROOT, "node_modules"), path.join(work, "node_modules"), "dir");
    console.log(`\n1/3 Applying the ${before.length} migrations before ${MISORDERED}…`);
    prisma(work, ["migrate", "deploy"]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // 2. The three that have to run in a different order than their names.
  console.log(`\n2/3 Applying ${[...MUST_PRECEDE, MISORDERED].join(", ")} in dependency order…`);
  for (const name of [...MUST_PRECEDE, MISORDERED]) {
    prisma(REPO_ROOT, ["db", "execute", "--file", path.join("prisma", "migrations", name, "migration.sql")]);
    prisma(REPO_ROOT, ["migrate", "resolve", "--applied", name]);
  }

  // 3. The rest, as a normal deploy would.
  console.log("\n3/3 Applying the remaining migrations…");
  prisma(REPO_ROOT, ["migrate", "deploy"]);
  console.log("\nDone. The database matches prisma/migrations; run `npx prisma db seed` next for the first login.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
