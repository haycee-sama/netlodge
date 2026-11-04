import { NextResponse } from "next/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

export async function GET() {
  return NextResponse.json({ message: "Hello, world!" });
}