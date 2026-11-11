import { NextResponse } from "next/server";
import { manifestFor } from "@/lib/server/farcaster-manifest";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
    return NextResponse.json(manifestFor(host), { headers: { "cache-control": "public, max-age=300", vary: "host" } });
  } catch (error) {
    console.error("Error generating manifest:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
