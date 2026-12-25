import { NextRequest, NextResponse } from "next/server";
import { listConversations, getConversation, isUuid } from "@/lib/conversations";

// The client id is a capability for that browser's chats, so it travels in a
// header (x-client-id), not in the URL where logs and history would capture it.
// GET  (header x-client-id)            -> list this browser's chats
// GET  (header x-client-id) ?id=<uuid> -> one chat's messages
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const clientId = req.headers.get("x-client-id");
  const id = searchParams.get("id");

  if (!clientId || clientId.length > 100) {
    return NextResponse.json({ error: "Missing or invalid client id." }, { status: 400 });
  }

  try {
    if (id) {
      // Keep a malformed id out of the uuid column: it is simply "not found".
      if (!isUuid(id)) {
        return NextResponse.json({ error: "Not found." }, { status: 404 });
      }
      const messages = await getConversation(id, clientId);
      if (!messages) {
        return NextResponse.json({ error: "Not found." }, { status: 404 });
      }
      return NextResponse.json({ messages });
    }

    const conversations = await listConversations(clientId);
    return NextResponse.json({ conversations });
  } catch (err) {
    console.error("Failed to load conversations:", err);
    return NextResponse.json({ error: "Could not load conversations." }, { status: 500 });
  }
}
