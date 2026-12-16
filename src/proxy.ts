import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const COOKIE_NAME = "safelinkhub_session";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.has(COOKIE_NAME);

  if (pathname.startsWith("/admin") && !hasSession) {
    const loginUrl = new URL("/auth/login", request.url);
    loginUrl.searchParams.set("callback", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Pas de renvoi /auth/login → /admin ici : le cookie peut porter une session
  // révoquée, /admin la refuserait et renverrait à la connexion, en boucle. Les
  // pages de connexion et d'inscription vérifient elles-mêmes la vraie session.
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
