// Garmin Connect Personal API client.
//
// Host, token exchange and paths follow Garmin's own reference client
// (github.com/garmin/connect-personal-api-python). Flow:
//   1. You create a Personal API key in Garmin Connect web settings.
//   2. POST it to the token endpoint with "Authorization: ApiKey <key>".
//      The response body is a JWT access token, valid up to 24 hours.
//      There are no refresh tokens: ask for a new one with the same key.
//   3. Call data endpoints with "Authorization: Bearer <token>".

export const GARMIN_BASE_URL =
  process.env.GARMIN_PERSONAL_API_BASE_URL?.replace(/\/$/, "") ?? "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const TIMEOUT_MS = 30_000;

export class GarminApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GarminApiError";
    this.status = status;
  }
}

// Garmin's gateway sometimes times out or throttles. Retry those, not real errors.
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 5;

async function fetchWithRetry(url: string | URL, init: RequestInit, label: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok || !RETRY_STATUS.has(res.status) || attempt === MAX_ATTEMPTS) return res;
      lastError = new GarminApiError(res.status, `${label} failed (${res.status})`);
      await res.body?.cancel();
      await sleep(retryDelayMs(attempt, res.headers.get("retry-after")));
    } catch (e) {
      // Network error or timeout.
      lastError = e;
      if (attempt === MAX_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt, null));
    }
  }
  throw lastError instanceof Error ? lastError : new GarminApiError(0, `${label} failed: ${String(lastError)}`);
}

export function retryDelayMs(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter !== null ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 60) * 1000;
  return Math.min(2 ** attempt, 30) * 1000; // 2, 4, 8, 16, 30 s
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// One token per key, reused until shortly before it expires (tokens last up to 24 h).
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export async function getAccessToken(apiKey: string): Promise<string> {
  if (!apiKey?.trim()) throw new GarminApiError(0, "GARMIN_PERSONAL_API_KEY is not set");
  const key = apiKey.trim();
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const res = await fetchWithRetry(
    `${GARMIN_BASE_URL}${TOKEN_PATH}`,
    { method: "POST", headers: { Accept: "*/*", Authorization: `ApiKey ${key}` } },
    "Token exchange",
  );
  if (!res.ok) {
    throw new GarminApiError(res.status, `Token exchange failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const token = (await res.text()).trim();
  tokenCache.set(key, { token, expiresAt: tokenExpiry(token) - 10 * 60_000 });
  return token;
}

/** Expiry from the JWT's exp claim, or 12 hours from now if it can't be read. */
export function tokenExpiry(token: string, now = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { exp?: number };
    if (typeof payload.exp === "number") return payload.exp * 1000;
  } catch {
    // Not a readable JWT.
  }
  return now + 12 * 3_600_000;
}

type Params = Record<string, string | number | undefined>;

export function createGarminClient(accessToken: string) {
  async function request(path: string, params: Params | undefined, accept: string): Promise<Response> {
    const url = new URL(`${GARMIN_BASE_URL}${path}`);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const res = await fetchWithRetry(url, { headers: { Accept: accept, Authorization: `Bearer ${accessToken}` } }, `GET ${path}`);
    if (!res.ok) {
      throw new GarminApiError(res.status, `GET ${path} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
    return res;
  }

  async function getJson(path: string, params?: Params): Promise<unknown> {
    const res = await request(path, params, "application/json");
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    /** Activity summaries, newest first. Page with start/limit. */
    searchActivities: (o: { start?: number; limit?: number; startDate?: string; endDate?: string }) =>
      getJson("/activitylist-service/activities/search/activities", {
        start: o.start ?? 0,
        limit: o.limit ?? 50,
        startDate: o.startDate,
        endDate: o.endDate,
      }),

    getActivity: (activityId: number | string) => getJson(`/activity-service/activity/${activityId}`),

    /** Original activity file, zipped. */
    downloadActivityZip: async (activityId: number | string): Promise<Uint8Array> => {
      const res = await request(
        `/download-service/files/activity/${activityId}`,
        undefined,
        "application/zip, application/x-zip-compressed, application/octet-stream",
      );
      return new Uint8Array(await res.arrayBuffer());
    },

    getDailyHrv: (startDate: string, endDate: string) => getJson(`/hrv-service/hrv/daily/${startDate}/${endDate}`),

    getSleepSummaries: (startDate: string, endDate: string) =>
      getJson("/sleep-service/sleep/dailySleepSummariesByDate", { startDate, endDate }),

    getDailySummaries: (startDate: string, endDate: string) =>
      getJson("/usersummary-service/v2/dailysummaries", { startDate, endDate }),

    getHeartRateZones: () => getJson("/biometric-service/heartRateZones/v2"),
  };
}

export type GarminClient = ReturnType<typeof createGarminClient>;
