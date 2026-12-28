import { sql } from "../../../lib/db.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const rows = await sql("select count(*)::int as rooms from rooms");
  return Response.json({ ok: true, rooms: rows[0]?.rooms ?? 0 });
}
