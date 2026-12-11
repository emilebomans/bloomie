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

export async function getAccessToken(apiKey: string): Promise<string> {
  if (!apiKey?.trim()) throw new GarminApiError(0, "GARMIN_PERSONAL_API_KEY is not set");
  const res = await fetch(`${GARMIN_BASE_URL}${TOKEN_PATH}`, {
    method: "POST",
    headers: { Accept: "*/*", Authorization: `ApiKey ${apiKey.trim()}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new GarminApiError(res.status, `Token exchange failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.text()).trim();
}

type Params = Record<string, string | number | undefined>;

export function createGarminClient(accessToken: string) {
  async function request(path: string, params: Params | undefined, accept: string): Promise<Response> {
    const url = new URL(`${GARMIN_BASE_URL}${path}`);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const res = await fetch(url, {
      headers: { Accept: accept, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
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
