import type { SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { clearSeedData, SEED_TAG } from "../lib/seed";

export { clearSeedData, SEED_TAG };

export function loadEnvFromArgs() {
  function loadEnvFile(path: string) {
    const text = readFileSync(path, "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }

  const args = process.argv.slice(2);
  const envFileArg = args.find((a) => a.startsWith("--env-file="));
  if (envFileArg) {
    loadEnvFile(resolve(process.cwd(), envFileArg.split("=")[1]));
    return;
  }
  if (args.includes("--prod")) return;
  const local = resolve(process.cwd(), ".env.local");
  if (existsSync(local)) loadEnvFile(local);
}

// re-export type for callers that typed against seed-lib
export type { SupabaseClient };
