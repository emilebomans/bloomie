// Service-role client: bypasses row-level security. Server and scripts only.
import { createClient } from "@supabase/supabase-js";
import { requireEnv } from "../env.ts";

export function createAdminClient() {
  return createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
