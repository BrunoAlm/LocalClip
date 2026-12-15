import { buildBackendUrl, createProxyResponse } from "@/server/backend-api";

// Every open LocalClip page holds this stream open; once none does, LocalClip stops itself (backend/src/presence.py).
// No session needed: it carries no data, and the sign-in page counts as an open page too.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const upstream = await fetch(buildBackendUrl("/presence"), {
      headers: { Accept: "text/event-stream" },
      // Closing the tab aborts this, which closes the backend stream: that is how the backend sees the page go.
      signal: request.signal,
      cache: "no-store",
    });
    return createProxyResponse(upstream);
  } catch {
    return new Response(null, { status: 502 });
  }
}
