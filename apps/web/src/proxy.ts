import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  authCookieOptions,
  SESSION_ONLY_COOKIE,
} from "@/lib/supabase/remember";

export const proxy = async (request: NextRequest) => {
  let response = NextResponse.next({ request });
  const isSessionOnly = request.cookies.get(SESSION_ONLY_COOKIE)?.value === "1";
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    return response;
  }
  const db = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values, headers) {
          for (const { name, value } of values) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of values) {
            response.cookies.set(
              name,
              value,
              authCookieOptions(options, isSessionOnly)
            );
          }
          if (headers) {
            for (const [name, value] of Object.entries(headers)) {
              response.headers.set(name, value);
            }
          }
        },
      },
    }
  );
  await db.auth.getUser();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};
export const config = {
  matcher: ["/((?!_next/static|_next/image|vendor/|favicon.ico|icon.svg).*)"],
};
