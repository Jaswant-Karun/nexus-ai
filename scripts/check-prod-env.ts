import path from "node:path";
import fs from "node:fs";
import dotenv from "dotenv";
import { validateProductionEnvironment } from "../apps/web/lib/env-validation";

const candidates = [
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../.env.local"),
  path.resolve(__dirname, "../apps/web/.env"),
  path.resolve(__dirname, "../apps/web/.env.local"),
];
for (const envPath of candidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

const result = validateProductionEnvironment();
console.log(JSON.stringify(result, null, 2));

if (!result.valid) {
  process.exitCode = 1;
}
