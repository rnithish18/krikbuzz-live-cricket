import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, "../../../.env");

/**
 * Load environment files safely without overwriting already-set env variables:
 * 1. Current working directory .env (e.g., server/.env) takes precedence over root .env.
 * 2. Repository root .env acts as a fallback for variables missing from server/.env (e.g., AI keys).
 * Real process.env variables (such as Render secrets) always win because override is false.
 */
export function loadEnvFiles(
  cwdEnvPath = path.resolve(process.cwd(), ".env"),
  rootEnvPath = ROOT_ENV_PATH
): { loaded: string[] } {
  const loaded: string[] = [];
  if (fs.existsSync(cwdEnvPath)) {
    dotenv.config({ path: cwdEnvPath, override: false });
    loaded.push("cwd/.env");
  }
  if (rootEnvPath !== cwdEnvPath && fs.existsSync(rootEnvPath)) {
    dotenv.config({ path: rootEnvPath, override: false });
    loaded.push("root/.env");
  }
  return { loaded };
}

loadEnvFiles();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required").optional(),
  REDIS_URL: z.string().optional(),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  SIMULATOR_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2000),
  AI_PRIMARY_PROVIDER: z.enum(["gemini", "groq"]).default("gemini"),
  AI_FALLBACK_PROVIDER: z.enum(["gemini", "groq", "none"]).default("groq"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("openai/gpt-oss-20b"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(4000),
  MODERATION_TIMEOUT_MS: z.coerce.number().int().min(500).max(5000).default(1500),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
