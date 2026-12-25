import "dotenv/config";
import { validateProductionEnvironment } from "../apps/web/lib/env-validation";

const result = validateProductionEnvironment();
console.log(JSON.stringify(result, null, 2));

if (!result.valid) {
  process.exitCode = 1;
}
