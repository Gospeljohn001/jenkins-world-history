import { updateRoom } from "../../../lib/rooms.js";
import { publicState, touchPlayer } from "../../../server/game.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const kind = url.searchParams.get("kind");
    if (!code) throw new Error("Missing room code.");
    if (kind === "host") {
      const hostToken = url.searchParams.get("hostToken");
      const loaded = await updateRoom(code, (game, stored) => {
        if (!hostToken || hostToken !== stored) throw new Error("Host session expired.");
        return { view: publicState(game, { role: "host" }) };
      });
      return Response.json({ state: loaded.view });
    }
    const playerId = url.searchParams.get("playerId");
    const token = url.searchParams.get("token");
    const loaded = await updateRoom(code, (game) => {
      const player = game.players.find((p) => p.id === playerId && p.token === token);
      if (!player) throw new Error("Could not restore that player.");
      touchPlayer(game, player.id);
      return { view: publicState(game, { role: "student", playerId: player.id }) };
    });
    return Response.json({ state: loaded.view });
  } catch (error) {
    return Response.json({ error: error?.message || "Something went wrong." }, { status: 400 });
  }
}
