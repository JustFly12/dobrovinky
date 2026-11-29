import { parseArgs } from "node:util";
import { createMigrator, schemaVersion } from "../../lib/db/migrator";

async function main() {
  const { values } = parseArgs({
    options: { file: { type: "string" }, to: { type: "string" } },
  });
  const filename = values.file ?? (process.env.DOBROVINKY_LOCAL_DB || ".local/db/dobrovinky.sqlite");
  const migrator = createMigrator({ kind: "local", filename });
  try {
    const to = values.to === undefined ? schemaVersion : Number(values.to);
    console.log(JSON.stringify(await migrator.migrate(to)));
  } finally {
    migrator.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Database migration failed");
  process.exitCode = 1;
});
