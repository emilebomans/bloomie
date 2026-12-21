// Keeps the Supabase session fresh and sends signed-out visitors to /login.
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LEGACY_REDIRECTS } from "@/lib/nav.ts";

const PUBLIC_PATHS = ["/login", "/auth", "/api/sync", "/api/health", "/api/mcp", "/api/calendar/inbound"]; // these API routes check their own secret or sign-in

export async function middleware(request: NextRequest) {
  // Old addresses from before the Sprint 16 menu (bookmarks, coach notes, the home-screen app).
  const legacy = LEGACY_REDIRECTS.find((r) => request.nextUrl.pathname === r.source || request.nextUrl.pathname.startsWith(`${r.source}/`));
  if (legacy) {
    const url = request.nextUrl.clone();
    url.pathname = legacy.destination + request.nextUrl.pathname.slice(legacy.source.length);
    return NextResponse.redirect(url, 308);
  }
  let response = NextResponse.next({ request });

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  if (!user && !PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|icon-192.png|icon-512.png|icon-maskable-512.png|apple-touch-icon.png|manifest.webmanifest|sw.js|offline.html).*)"],
};
