const { execSync } = require("child_process");

const dbUrl =
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  "";

if (process.env.VERCEL === "1" && (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://"))) {
  console.log("[vercel-db-push] Syncing Prisma schema to Neon Postgres...");
  try {
    execSync("npx prisma db push --skip-generate", { stdio: "inherit" });
    console.log("[vercel-db-push] Schema sync complete.");
  } catch (err) {
    console.error("[vercel-db-push] Schema sync failed:", err.message);
    process.exit(1);
  }
} else {
  console.log("[vercel-db-push] Skipping db push outside Vercel Postgres environment.");
}
