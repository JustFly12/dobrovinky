if (process.argv.length === 2 || process.argv[2] === "--help") {
  console.log("Usage: npm run worker -- ingestion-seed|ingestion-tick [--file FILE]");
} else {
  try {
    const { runIngestionCli } = await import("./ingestion/cli.ts");
    await runIngestionCli(process.argv.slice(2));
  } catch (error) {
    if (error instanceof Error && ["Unknown worker command", "Invalid fetch timeout"].includes(error.message)) {
      console.error(error.message);
    } else {
      console.error("Ingestion worker failed. Verify the local database migration and configured route.");
    }
    process.exitCode = 1;
  }
}
