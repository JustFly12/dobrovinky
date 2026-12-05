if (process.argv.length === 2 || process.argv[2] === "--help") {
  console.log("Usage: npm run worker -- ingestion-seed|ingestion-tick|jokes-seed|jokes-import [--file FILE] [--manifest FILE]");
  console.log("       npm run worker -- ingestion-status --file FILE");
  console.log("       npm run worker -- ingestion-activity --file FILE|--hosted [--since ISO] [--limit N]");
  console.log("       npm run worker -- ingestion-tick --hosted");
  console.log("       npm run worker -- news-tick --hosted|--file FILE");
  console.log("       npm run worker -- release-tick --policy-version VERSION [--file FILE]");
  console.log("       npm run worker -- read-broker --file FILE (requires DOBROVINKY_READ_BROKER_SOCKET and DOBROVINKY_CURSOR_SECRET)");
  console.log("       npm run worker -- sqlite-wal-anchor --file FILE");
  console.log("       dobrovinky-worker sqlite-snapshot --file FILE --output FILE (requires the packaged maintenance gate)");
  console.log("       dobrovinky-worker backup-cutoff --file FILE --output DIRECTORY (requires the packaged maintenance gate)");
  console.log("       dobrovinky-worker backup-generation --file FILE --output DIRECTORY [--recover]");
  console.log("       dobrovinky-worker backup-verify --input DIRECTORY --marker-sha256 LOWERCASE_SHA256");
  console.log("       npm run worker -- withdraw --file FILE --article ID --reason TEXT --request-id UUID [--recover-tail]");
} else {
  try {
    if (process.argv[2] === "ingestion-status") {
      const { runStatusCli } = await import("./ingestion/status.ts");
      console.log(JSON.stringify(await runStatusCli(process.argv.slice(3)), null, 2));
    } else if (process.argv[2] === "ingestion-activity") {
      const { ActivityArgumentsError, runActivityCli } = await import("./ingestion/activity.ts");
      try {
        console.log(JSON.stringify(await runActivityCli(process.argv.slice(3)), null, 2));
      } catch (error) {
        if (!(error instanceof ActivityArgumentsError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else if (process.argv[2] === "news-tick") {
      const { runNewsCli } = await import("./editorial/cli.ts");
      console.log(JSON.stringify(await runNewsCli(process.argv.slice(2))));
    } else if (process.argv[2].startsWith("jokes-")) {
      const { runJokeCli } = await import("./jokes/cli.ts");
      await runJokeCli(process.argv.slice(2));
    } else if (process.argv[2] === "release-tick") {
      const { runPublicationCli } = await import("./publication/cli.ts");
      console.log(JSON.stringify(await runPublicationCli(process.argv.slice(2))));
    } else if (process.argv[2] === "read-broker") {
      const { runReadBrokerCli } = await import("./publication/read-broker.ts");
      await runReadBrokerCli(process.argv.slice(3));
    } else if (process.argv[2] === "sqlite-wal-anchor") {
      const { SqliteWalAnchorError, runSqliteWalAnchorCli } = await import("./operations/sqlite-wal-anchor.ts");
      try {
        await runSqliteWalAnchorCli(process.argv.slice(3));
      } catch (error) {
        if (!(error instanceof SqliteWalAnchorError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else if (process.argv[2] === "sqlite-snapshot") {
      const { SqliteSnapshotError, runSqliteSnapshotCli } = await import("./operations/sqlite-snapshot.ts");
      try {
        console.log(JSON.stringify(await runSqliteSnapshotCli(process.argv.slice(3))));
      } catch (error) {
        if (!(error instanceof SqliteSnapshotError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else if (process.argv[2] === "backup-verify") {
      const { SqliteSnapshotError } = await import("./operations/sqlite-snapshot.ts");
      try {
        const { runBackupVerifyCli } = await import("./operations/backup-generation.ts");
        console.log(JSON.stringify(runBackupVerifyCli(process.argv.slice(3))));
      } catch (error) {
        if (!(error instanceof SqliteSnapshotError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else if (["backup-cutoff", "backup-generation"].includes(process.argv[2])) {
      const { SqliteSnapshotError } = await import("./operations/sqlite-snapshot.ts");
      try {
        const run = process.argv[2] === "backup-cutoff" ?
          (await import("./operations/backup-cutoff.ts")).runBackupCutoffCli :
          (await import("./operations/backup-generation.ts")).runBackupGenerationCli;
        console.log(JSON.stringify(await run(process.argv.slice(3))));
      } catch (error) {
        if (!(error instanceof SqliteSnapshotError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else if (process.argv[2] === "withdraw") {
      const { WithdrawalCliError, runWithdrawalCli } = await import("./operations/withdraw.ts");
      try {
        console.log(JSON.stringify(await runWithdrawalCli(process.argv.slice(3))));
      } catch (error) {
        if (!(error instanceof WithdrawalCliError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    } else {
      const { runIngestionCli } = await import("./ingestion/cli.ts");
      await runIngestionCli(process.argv.slice(2));
    }
  } catch (error) {
    if (error instanceof Error && ["Unknown worker command", "Invalid fetch timeout", "Invalid hosted ingestion configuration",
      "Release tick requires --policy-version", "Invalid refresh configuration",
      "ingestion-status requires --file FILE"].includes(error.message)) {
      console.error(error.message);
    } else {
      console.error("Worker failed. Verify the database, schema and configured route.");
    }
    process.exitCode = 1;
  }
}
