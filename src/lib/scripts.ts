// The script repository (Tools, Scripts): Script entries across organizations. Pure helpers, unit tested.

export const SCRIPT_LANGUAGES: [string, string][] = [
  ["powershell", "PowerShell"], ["bash", "Bash / shell"], ["cmd", "Batch / CMD"], ["python", "Python"], ["sql", "SQL"], ["other", "Other"],
];

const EXTENSIONS: Record<string, string> = { powershell: "ps1", bash: "sh", cmd: "cmd", python: "py", sql: "sql" };

export const languageLabel = (lang: string | null | undefined) => SCRIPT_LANGUAGES.find(([v]) => v === lang)?.[1] ?? "Other";

/** A safe file name for downloading a script: its title, with the extension its language uses. */
export function scriptFileName(name: string, lang: string | null | undefined): string {
  const base = name.normalize("NFKD").replace(/[^\w .-]+/g, "").trim().replace(/\s+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 80) || "script";
  return `${base}.${EXTENSIONS[lang ?? ""] ?? "txt"}`;
}
