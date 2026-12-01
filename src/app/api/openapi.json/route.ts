import { NextResponse } from "next/server";
import { buildOpenApi } from "@/server/openapi";

export function GET(req: Request) {
  return NextResponse.json(buildOpenApi(new URL(req.url).origin));
}
