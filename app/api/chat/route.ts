import { NextRequest, NextResponse } from "next/server";
import { findOccupation, getOccupationDetails } from "@/lib/onet";

// This runs on the server only. The browser never sees this code or the key.

// The rules the model must follow. Step 8 will tighten this closed-RAG wording.
const SYSTEM = `You are CareerCompass, a careers assistant. You may ONLY use facts returned by the tools, which come from the U.S. Department of Labor O*NET database.

For any question about a job, career, skill, or task:
1. Call find_occupation with a short keyword (for example "nurse" or "data analyst"), not the whole sentence.
2. Choose the closest matching occupation and call get_occupation_details with its code.
3. Answer using only the skills, knowledge, and tasks it returns.

If the tools return nothing useful, say that you can only answer from O*NET data and do not have that. Never invent skills, tasks, salaries, pay, or requirements. Keep answers short and in plain text, no markdown.`;

// The menu of tools we offer the model. The model picks the arguments; the
// server is the only thing that runs SQL.
const tools = [
  {
    type: "function",
    function: {
      name: "find_occupation",
      description:
        "Find O*NET occupations whose title matches a keyword. Call this first to turn the job in the question into an occupation code. Pass one short occupation keyword like 'nurse', not the whole question.",
      parameters: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "A short occupation keyword, e.g. 'nurse'." },
        },
        required: ["keyword"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_occupation_details",
      description:
        "Get the O*NET facts (top skills, top knowledge areas, and core tasks) for one occupation code such as '29-1141.00'. Call this after find_occupation to get the facts you must answer from.",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "An O*NET-SOC code, e.g. '29-1141.00'." },
        },
        required: ["code"],
      },
    },
  },
];

type ToolCall = { id: string; function: { name: string; arguments: string } };
type ChatMessage = {
  role: string;
  content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
type ChatResponse = { choices?: { message?: ChatMessage }[] };

async function callModel(messages: ChatMessage[]): Promise<ChatResponse> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "openai/gpt-4o-mini",
      messages,
      tools,
      tool_choice: "auto",
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter error: ${await res.text()}`);
  }
  return res.json();
}

export async function POST(req: NextRequest) {
  try {
    const { message } = await req.json();
    if (!message || typeof message !== "string") {
      return NextResponse.json({ error: "Please send a message." }, { status: 400 });
    }

    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM },
      { role: "user", content: message },
    ];
    let source: string | undefined;

    // The tool-calling loop: the model may ask for a tool, we run it and hand
    // the result back, until the model returns a plain text answer.
    for (let step = 0; step < 5; step++) {
      const data = await callModel(messages);
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        return NextResponse.json({ error: "The AI service returned nothing." }, { status: 502 });
      }
      messages.push(msg);

      const calls = msg.tool_calls;
      if (!calls || calls.length === 0) {
        // No tool requested: this is the final answer.
        return NextResponse.json({ reply: msg.content ?? "No reply.", source });
      }

      for (const call of calls) {
        let args: { keyword?: string; code?: string } = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          args = {};
        }

        let result: unknown;
        if (call.function.name === "find_occupation") {
          result = await findOccupation(String(args.keyword ?? ""));
        } else if (call.function.name === "get_occupation_details") {
          const details = await getOccupationDetails(String(args.code ?? ""));
          if (details.found) source = `${details.title} (${details.code})`;
          result = details;
        } else {
          result = { error: "unknown tool" };
        }

        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }
    }

    // Safety net: the model kept asking for tools and never answered.
    return NextResponse.json({ reply: "Sorry, I could not complete that lookup.", source });
  } catch {
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
