import { accessToken, verifyAccessToken } from "../../lib/access.js";

// Everything under /private (the page and /private/api) requires a Cloudflare
// Access login. Until ACCESS_TEAM_DOMAIN and ACCESS_AUD are set, it stays shut.

function page(status, title, message) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | Steve Oglesby</title><link rel="stylesheet" href="/assets/jbs.css"></head>
<body><main class="wrap"><h1>${title}</h1><p>${message}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}

const isLocal = (url) => url.hostname === "localhost" || url.hostname === "127.0.0.1";

export async function onRequest(context) {
  const { request, env, next, data } = context;
  const url = new URL(request.url);

  let email = null;
  if (isLocal(url) && env.DEV_OWNER_EMAIL) {
    // Local test runs only; set in .dev.vars, never in production.
    email = env.DEV_OWNER_EMAIL;
  } else if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return page(503, "Not switched on yet", "The private page's sign-in hasn&rsquo;t been set up yet.");
  } else {
    try {
      email = await verifyAccessToken(accessToken(request), { teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD });
    } catch (err) {
      console.error("Access check failed:", err);
      return page(503, "Sign-in unavailable", "We couldn&rsquo;t check your sign-in. Please try again in a minute.");
    }
  }
  const owners = (env.OWNER_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!email || (owners.length && !owners.includes(email.toLowerCase()))) {
    return page(403, "Private", "This page is private.");
  }

  // Changes must come from our own page.
  if (request.method !== "GET" && request.method !== "HEAD" && request.headers.get("Origin") !== url.origin) {
    return Response.json({ error: "Bad origin" }, { status: 403 });
  }

  data.email = email.toLowerCase();
  const res = await next();
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", "no-store");
  out.headers.set("X-Robots-Tag", "noindex");
  return out;
}
