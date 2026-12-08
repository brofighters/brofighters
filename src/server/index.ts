/**
 * Cloudflare Worker "brofighters" (https://brofighters.galvingames.workers.dev).
 * Static game files are served by Cloudflare's asset layer; only /api/* reaches
 * this code (see wrangler.jsonc run_worker_first). See ONLINE.md.
 */

import { CODE_ALPHABET, CODE_LENGTH, CODE_PATTERN } from "../net/protocol";
import type { Room } from "./room";

export { Room } from "./room";

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/rooms" && request.method === "POST") {
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomCode();
        const room = env.ROOM.get(env.ROOM.idFromName(code));
        if (await room.create(code)) return Response.json({ code });
      }
      return new Response("Could not make a room code, try again.", { status: 503 });
    }

    const ws = pathname.match(/^\/api\/rooms\/([A-Z]+)\/ws$/);
    if (ws) {
      const code = ws[1]!;
      if (!CODE_PATTERN.test(code)) return new Response("Bad room code", { status: 400 });
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected a WebSocket", { status: 426 });
      }
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
    }

    if (pathname === "/api/health") return Response.json({ ok: true });

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
