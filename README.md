# The Mad Teacher

A live, real-time classroom co-op game for **AP Modern World History — Unit 6: Consequences of Industrialization (1700–1900)**.

The teacher hosts on a projector. Students join from phones or laptops with a 4-letter room code. The class answers AP-style questions together to damage **The Mad Teacher** of Industrialization while keeping the party standing.

## Play locally

```bash
npm install
npm run build
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

For development:

```bash
npm install
npm run dev
```

Room state is stored in Postgres when `DATABASE_URL` is set, and in local PGlite otherwise. Clients sync with short HTTP polling so the game works on hosts that serve Next.js routes rather than a custom WebSocket process.

## How a class runs

1. Teacher chooses **Host a Game** and projects the room code / QR code.
2. Students choose **Join a Game**, enter the code, a display name, and a flavor role (Historian, Diplomat, Revolutionary, Medic).
3. Optional: **Add Demo Bots** to solo-test a full classroom.
4. **Start Game**, students tap A/B/C/D, then **Show/Resolve Round**.
5. Correct answers damage the boss. Misses damage the student. Downed students stay in the game and can revive by answering correctly. Medics and streaked players can heal classmates.

No login is required.

## Tests

```bash
npm test
npm run build
npm run test:e2e
```
