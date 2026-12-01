// Runs once when the server starts. Starts the background jobs (alerts, breach checks, Entra sync).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.MUNKIVAULT_JOBS !== "off") {
    const { startJobs } = await import("./lib/jobs");
    startJobs();
  }
}
