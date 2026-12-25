import { NextResponse, type NextRequest } from "next/server";

// Optimistic gate only: send visitors without a session cookie to /login.
// Real authentication happens on the server for every API call (see
// lib/server/http.ts) — this never grants access by itself.
const SESSION_COOKIES = ["__Host-fw_session", "fw_session"];

export function proxy(req: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => Boolean(req.cookies.get(name)?.value));
  if (!hasSession) return NextResponse.redirect(new URL("/login", req.url));
  // Home is the pixel village. FW_HOME=rafa opens Rafa's one-task screen first instead; "/?game=1" still reaches the game.
  if (process.env.FW_HOME === "rafa" && req.nextUrl.pathname === "/" && !req.nextUrl.searchParams.has("game")) {
    return NextResponse.redirect(new URL("/os", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|login|assets|_next/static|_next/image|favicon.ico|icon.svg|sw.js|sounds|.*\\.(?:png|svg|ico|webmanifest|txt)$).*)"],
};
