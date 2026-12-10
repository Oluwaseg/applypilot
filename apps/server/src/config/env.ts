import "dotenv/config";

function readInt(
  name: string,
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return parsed;
}

const readPort = (value: string | undefined, fallback: number): number =>
  readInt("PORT", value, fallback, 1, 65535);

export const env = {
  host: process.env.HOST ?? "127.0.0.1",
  port: readPort(process.env.PORT, 7331),
  nodeEnv: process.env.NODE_ENV ?? "development",
  extensionOrigin: process.env.EXTENSION_ORIGIN ?? null,
  isProduction: process.env.NODE_ENV === "production",
  aiBaseUrl: (process.env.AI_BASE_URL ?? "http://127.0.0.1:4000/v1").replace(/\/+$/, ""),
  aiModel: process.env.AI_MODEL ?? "gpt-4o-mini",
  aiApiKey: process.env.AI_API_KEY ?? "local",
  aiTimeoutMs: readInt("AI_TIMEOUT_MS", process.env.AI_TIMEOUT_MS, 20000, 1000, 120000),
} as const;
