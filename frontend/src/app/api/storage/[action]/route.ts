import { NextResponse } from "next/server";

import { createTextProxyResponse, fetchBackend } from "@/server/backend-api";
import { getServerSession } from "@/server/session";

const ACTIONS = new Set(["choose", "move"]);

// Settings > Storage: open Windows' folder picker (choose) or move every file to another folder (move).
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { action } = await params;
  if (!ACTIONS.has(action)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const body = await request.text();
  const upstream = await fetchBackend(`/admin/storage/${action}`, {
    method: "POST",
    userId: session.user.id,
    cache: "no-store",
    ...(body ? { body, extraHeaders: { "Content-Type": "application/json" } } : {}),
  });
  return createTextProxyResponse(upstream);
}
