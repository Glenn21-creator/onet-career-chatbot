import { sql } from "@/lib/db";

// A v4-style UUID shape check, enough to keep malformed ids out of the uuid
// columns (which would otherwise throw a Postgres error and 500 the request).
export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

// A conversation is saved as one row: the whole chat lives in the `messages`
// JSON column. Only the server touches this table; the browser never does.

export type StoredMsg = { role: "user" | "assistant"; content: string; source?: string };
export type ConversationSummary = { id: string; title: string; updatedAt: string };

// Save one question-and-answer turn. With no conversationId we start a new row;
// with one we append the two new messages to the existing chat.
export async function saveTurn(params: {
  clientId: string;
  conversationId?: string | null;
  title: string;
  userMessage: StoredMsg;
  assistantMessage: StoredMsg;
}): Promise<string> {
  const { clientId, conversationId, title, userMessage, assistantMessage } = params;
  // Let the driver serialize the array as jsonb (sql.json), so the two new
  // messages are appended as objects, not as a nested string.
  const pair = sql.json([userMessage, assistantMessage]);

  if (conversationId) {
    const updated = await sql<{ id: string }[]>`
      UPDATE conversations
      SET messages = messages || ${pair}::jsonb,
          updated_at = now()
      WHERE id = ${conversationId} AND client_id = ${clientId}
      RETURNING id`;
    if (updated.length > 0) return updated[0].id;
    // The id did not belong to this browser: fall through and start a new chat.
  }

  const inserted = await sql<{ id: string }[]>`
    INSERT INTO conversations (client_id, title, messages)
    VALUES (${clientId}, ${title}, ${pair})
    RETURNING id`;
  return inserted[0].id;
}

// The pane's list: this browser's chats, newest first.
export async function listConversations(clientId: string): Promise<ConversationSummary[]> {
  const rows = await sql<{ id: string; title: string; updated_at: Date }[]>`
    SELECT id, title, updated_at
    FROM conversations
    WHERE client_id = ${clientId}
    ORDER BY updated_at DESC
    LIMIT 50`;
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at.toISOString() }));
}

// All messages of one saved chat, but only if it belongs to this browser.
export async function getConversation(
  id: string,
  clientId: string,
): Promise<StoredMsg[] | null> {
  const rows = await sql<{ messages: StoredMsg[] }[]>`
    SELECT messages
    FROM conversations
    WHERE id = ${id} AND client_id = ${clientId}
    LIMIT 1`;
  if (rows.length === 0) return null;
  return rows[0].messages;
}
