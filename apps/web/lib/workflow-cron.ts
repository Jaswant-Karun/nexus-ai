const PRESETS: Record<string, string> = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
};

interface CronFields {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

function parseCronField(raw: string, min: number, max: number, label: string): Set<number> {
  const result = new Set<number>();
  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`Invalid cron ${label} field: "${raw}"`);
  }

  for (const part of parts) {
    const [rangePart, stepPart] = part.split("/");
    const step = stepPart !== undefined ? Number.parseInt(stepPart, 10) : 1;
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron step in ${label}: "${part}"`);
    }

    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-").map((v) => Number.parseInt(v, 10));
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) {
          throw new Error(`Invalid cron range in ${label}: "${part}"`);
        }
        start = a;
        end = b;
      } else {
        const single = Number.parseInt(rangePart, 10);
        if (!Number.isInteger(single) || single < min || single > max) {
          throw new Error(`Invalid cron value in ${label}: "${part}"`);
        }
        start = single;
        end = stepPart !== undefined ? max : single;
      }
    }

    for (let v = start; v <= end; v += step) {
      result.add(v);
    }
  }
  return result;
}

export function parseCronExpression(expr: string): CronFields {
  const normalized = PRESETS[expr.trim().toLowerCase()] ?? expr.trim();
  const tokens = normalized.split(/\s+/);
  if (tokens.length !== 5) {
    throw new Error("Cron expression must have 5 fields: minute hour day-of-month month day-of-week.");
  }

  return {
    minutes: parseCronField(tokens[0], 0, 59, "minute"),
    hours: parseCronField(tokens[1], 0, 23, "hour"),
    daysOfMonth: parseCronField(tokens[2], 1, 31, "day-of-month"),
    months: parseCronField(tokens[3], 1, 12, "month"),
    daysOfWeek: parseCronField(tokens[4], 0, 6, "day-of-week"),
  };
}

export function validateCronExpression(expr: string): { valid: boolean; error?: string } {
  try {
    parseCronExpression(expr);
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : "Invalid cron expression" };
  }
}

export function computeNextCronRun(expr: string, fromDate = new Date()): Date {
  const fields = parseCronExpression(expr);
  // Start searching on the next whole minute (UTC)
  const cursor = new Date(
    Date.UTC(
      fromDate.getUTCFullYear(),
      fromDate.getUTCMonth(),
      fromDate.getUTCDate(),
      fromDate.getUTCHours(),
      fromDate.getUTCMinutes() + 1,
      0,
      0,
    ),
  );

  // Search up to 366 days (527,040 minutes)
  const maxIterations = 366 * 24 * 60;
  for (let i = 0; i < maxIterations; i++) {
    const month = cursor.getUTCMonth() + 1;
    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const hour = cursor.getUTCHours();
    const minute = cursor.getUTCMinutes();

    if (
      fields.months.has(month) &&
      fields.daysOfMonth.has(dom) &&
      fields.daysOfWeek.has(dow) &&
      fields.hours.has(hour) &&
      fields.minutes.has(minute)
    ) {
      return cursor;
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  throw new Error(`No matching run date found within 366 days for cron "${expr}".`);
}

export function describeCronExpression(expr: string): string {
  const normalized = PRESETS[expr.trim().toLowerCase()] ?? expr.trim();
  const parts = normalized.split(/\s+/);
  if (parts.length !== 5) return expr;
  const [m, h, dom, mon, dow] = parts;
  if (m.startsWith("*/") && h === "*" && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${m.slice(2)} minute(s)`;
  }
  if (m === "0" && h.startsWith("*/") && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${h.slice(2)} hour(s)`;
  }
  if (/^\d+$/.test(m) && /^\d+$/.test(h) && dom === "*" && mon === "*" && dow === "*") {
    return `Daily at ${h.padStart(2, "0")}:${m.padStart(2, "0")} UTC`;
  }
  if (/^\d+$/.test(m) && /^\d+$/.test(h) && dom === "*" && mon === "*" && /^\d+$/.test(dow)) {
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return `Every ${names[Number(dow)] ?? dow} at ${h.padStart(2, "0")}:${m.padStart(2, "0")} UTC`;
  }
  return `Cron (${normalized})`;
}

