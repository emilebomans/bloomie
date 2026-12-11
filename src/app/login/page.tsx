import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";

async function sendLink(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const allowed = (process.env.BLOOMIE_ALLOWED_EMAIL ?? "").trim().toLowerCase();
  // Same answer either way, so the page does not reveal which email is allowed.
  if (email && email === allowed) {
    const origin = (await headers()).get("origin") ?? "";
    const supabase = await createClient();
    await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback` } });
  }
  redirect("/login?sent=1");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return (
    <main className="login">
      <h1>Bloomie</h1>
      {sent ? (
        <p>If that address is allowed, a sign-in link is on its way. Open it on this device.</p>
      ) : (
        <form action={sendLink}>
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <button type="submit">Send sign-in link</button>
        </form>
      )}
      {error ? <p className="warn">Sign-in failed. Ask for a new link.</p> : null}
    </main>
  );
}
