import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

// The version this PC runs and the automatic update from the fork (sidebar). Checked on this PC only.
async function proxy(method: "GET" | "POST", request: Request) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const search = new URL(request.url).search;
  const upstream = await fetchBackend(`/admin/update${search}`, { method, userId: session.user.id, cache: "no-store" });
  return createTextProxyResponse(upstream);
}

export const GET = (request: Request) => proxy("GET", request);
export const POST = (request: Request) => proxy("POST", request);
