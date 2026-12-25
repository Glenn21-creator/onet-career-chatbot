import { NextRequest, NextResponse } from "next/server";

// This runs on the server only. The browser never sees this code or the key.
export async function POST(req: NextRequest) {
  try {
    // 1. Read the user's message out of the incoming request.
    const { message } = await req.json();

    if (!message || typeof message !== "string") {
      return NextResponse.json({ error: "Please send a message." }, { status: 400 });
    }

    // 2. Call OpenRouter (the AI gateway) with the secret key from .env.local.
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-4o-mini",
        messages: [
          { role: "system", content: "You are a helpful career assistant." },
          { role: "user", content: message },
        ],
      }),
    });

    // 3. If OpenRouter returns an error, pass a clean message back.
    if (!response.ok) {
      const detail = await response.text();
      return NextResponse.json(
        { error: "The AI service failed.", detail },
        { status: 502 },
      );
    }

    // 4. Pull the model's text answer out of the response and return it.
    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content ?? "No reply.";

    return NextResponse.json({ reply });
  } catch {
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
