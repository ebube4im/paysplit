import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** Pages that require a signed-in user. API routes authenticate themselves (requireUser). */
const PROTECTED = [
  "/dashboard",
  "/transactions",
  "/destinations",
  "/split-rules",
  "/notifications",
  "/settings",
  "/onboarding",
];
/** Pages a signed-in user should not see. */
const GUEST_ONLY = ["/sign-in", "/sign-up"];

const matches = (path: string, list: string[]) =>
  list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Refreshes the Supabase session cookie on every page request (PLAN.md §7) and redirects
 * between guest and app areas. Authorisation is still enforced server-side in each page/API.
 */
export async function middleware(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of list) {
          res.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
          });
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const path = req.nextUrl.pathname;

  if (!user && path.startsWith("/admin") && path !== "/admin/sign-in") {
    const to = req.nextUrl.clone();
    to.pathname = "/admin/sign-in";
    to.search = "";
    return NextResponse.redirect(to);
  }
  if (!user && matches(path, PROTECTED)) {
    const to = req.nextUrl.clone();
    to.pathname = "/sign-in";
    to.search = `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(to);
  }
  if (user && matches(path, GUEST_ONLY)) {
    const to = req.nextUrl.clone();
    to.pathname = "/dashboard";
    to.search = "";
    return NextResponse.redirect(to);
  }
  return res;
}

export const config = {
  matcher: [
    // Everything except API routes, Next internals and static files.
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
