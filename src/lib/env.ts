export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export const TIME_ZONE = process.env.BLOOMIE_TIMEZONE ?? "Europe/Luxembourg";
