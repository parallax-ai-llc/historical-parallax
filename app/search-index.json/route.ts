import { NextResponse } from "next/server";
import { getSearchIndex } from "@/lib/articles";

// Built once at export time. worker/index.js filters it to answer /api/search?q=.
export const dynamic = "force-static";

export async function GET() {
  return NextResponse.json(getSearchIndex());
}
