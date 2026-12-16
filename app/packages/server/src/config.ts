import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  MEDIA_ROOT: z.string().default('/mnt/media'),
  RADARR_URL: z.string().default('http://127.0.0.1:7878'),
  RADARR_API_KEY: z.string().default(''),
  SONARR_URL: z.string().default('http://127.0.0.1:8989'),
  SONARR_API_KEY: z.string().default(''),
  PROWLARR_URL: z.string().default('http://127.0.0.1:9696'),
  PROWLARR_API_KEY: z.string().default(''),
  JELLYFIN_URL: z.string().default('http://127.0.0.1:8096'),
  JELLYFIN_API_KEY: z.string().default(''),
  JELLYFIN_WEB_URL: z.string().default('auto'),
  TMDB_API_KEY: z.string().default(''),
  APP_PASSCODE: z.string().default(''),
  MOCK_MODE: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true' || v === '1'),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}
