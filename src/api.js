export async function postGame(body) {
  const res = await fetch("/api/game", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || "Request failed.");
  return data;
}

export async function fetchState(session) {
  const params = new URLSearchParams({ code: session.code, kind: session.kind });
  if (session.kind === "host") params.set("hostToken", session.hostToken);
  if (session.kind === "student") {
    params.set("playerId", session.playerId);
    params.set("token", session.token);
  }
  const res = await fetch(`/api/state?${params.toString()}`, { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || "Could not refresh the room.");
  return data.state;
}
