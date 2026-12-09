import "dotenv/config";

function readPort(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT: ${value}`);
  }
  return parsed;
}

export const env = {
  host: process.env.HOST ?? "127.0.0.1",
  port: readPort(process.env.PORT, 7331),
  nodeEnv: process.env.NODE_ENV ?? "development",
  extensionOrigin: process.env.EXTENSION_ORIGIN ?? null,
  isProduction: process.env.NODE_ENV === "production",
} as const;
