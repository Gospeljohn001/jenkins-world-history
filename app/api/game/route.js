import { applyOp } from "../../../lib/rooms.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request) {
  try {
    const body = await request.json();
    const result = await applyOp(body);
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error?.message || "Something went wrong." }, { status: 400 });
  }
}
