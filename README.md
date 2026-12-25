# CareerCompass

A career chatbot that answers questions about United States occupations using **only** official O\*NET data from the U.S. Department of Labor. Ask what a job does, what skills it needs, or what its day to day tasks are, and every answer is drawn from the database, not from the model's own memory.

This is a closed Retrieval Augmented Generation (closed RAG) app. In plain English: the model is not allowed to answer from general knowledge. The server looks up real facts in the database, hands them to the model, and the model may only use those facts. If the data does not cover the question, the bot says so instead of guessing.

## Features

- Answers grounded in O\*NET: top skills, top knowledge areas, and core tasks for an occupation.
- Every grounded answer shows its source, for example "Based on O\*NET: Registered Nurses (29-1141.00)".
- Refuses off topic questions, pay or salary questions (the loaded data has no wages), and attempts to make it ignore its rules.
- Handles messy phrasing: "someone who looks after patients" resolves to the right occupation.
- A conversation history pane, saved per browser (no login).
- Light, accessible UI: visible focus ring, screen reader live region, works on desktop and mobile.

## How it works

The model never touches the database. The server is the only thing that runs SQL. The model is given a small menu of tools and chooses which to call and with what arguments. This is **function calling**, the same pattern that MCP is built on.

```
Browser  ->  /api/chat (your server)  ->  OpenRouter (the model)
                     |                             |
                     |   1. model: "call find_occupation('nurse')"
                     |<----------------------------|
         2. server runs SQL in lib/onet.ts
                     |---------------------------->|
                     |   3. model: "call get_occupation_details('29-1141.00')"
                     |<----------------------------|
         4. server runs the fact queries
                     |---------------------------->|
                     |   5. model writes the answer from those facts only
                     |<----------------------------|
Browser  <-  { reply, source }
```

**Closed RAG has two halves, and you need both:**

1. **The retrieval** (the facts): the SQL queries in `lib/onet.ts` fetch real rows from the database.
2. **The system prompt** (the rule): the prompt in `app/api/chat/route.ts` forces the model to answer only from those facts, refuse what is not covered, and stay on task.

Remove either half and it stops being closed RAG.

### The two tools

- `find_occupation(keyword)`: turns a keyword like "nurse" into matching O\*NET occupation codes. If the first search finds nothing, the model retries once with a broader word.
- `get_occupation_details(code)`: returns the top skills, top knowledge areas, and core tasks for one occupation code. Skills and knowledge store coded element ids, so the query joins `content_model_reference` to swap each code for its readable name (for example "Active Listening"), keeps only the Importance score, and sorts to the most important.

## Tech stack

- **Next.js 16** (App Router, TypeScript) with React 19 and Tailwind CSS v4
- **Supabase Postgres** for the O\*NET data and saved conversations
- **OpenRouter** for the model (`openai/gpt-4o-mini`), called server side so the key never reaches the browser
- **postgres** (npm) as the database client

## Project structure

```
app/
  page.tsx              The chat screen (welcome, conversation, history pane, input)
  layout.tsx            Page metadata and fonts
  globals.css           Light theme design tokens
  api/
    chat/route.ts       The chat endpoint: tools, the function-calling loop, the closed-RAG system prompt
    conversations/route.ts  List or load this browser's saved chats
lib/
  db.ts                 Cached server-only Postgres connection
  onet.ts               The two lookup tools (the retrieval half of closed RAG)
  conversations.ts      Save, list, and load conversations
```

## Running locally

### 1. Prerequisites

- Node.js 20 or newer
- A Postgres database (this project uses Supabase) loaded with the O\*NET 31.1 tables:
  `occupation_data`, `essential_skills`, `knowledge`, `task_statements`, `content_model_reference`, `scales_reference`.
  The O\*NET database is available from the [O\*NET Resource Center](https://www.onetcenter.org/database.html).
- An [OpenRouter](https://openrouter.ai) API key.

### 2. Environment variables

Create a file named `.env.local` in the project root (it is git ignored, so secrets never get committed):

```
OPENROUTER_API_KEY=your-openrouter-key
DATABASE_URL=postgresql://user:password@host:5432/postgres
```

### 3. The conversations table

The history pane needs one extra table. Run this in your database (for Supabase, use the SQL Editor):

```sql
create table conversations (
  id         uuid primary key default gen_random_uuid(),
  client_id  text not null,
  title      text not null,
  messages   jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index conversations_client_updated_idx
  on conversations (client_id, updated_at desc);
```

Each saved chat is one row. The whole conversation lives in the `messages` JSON column, and `client_id` is a per browser id so a visitor only ever sees their own chats.

### 4. Install and run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Checks before committing

There is no CI yet, so run these by hand:

```bash
npm run lint
npx tsc --noEmit
```

## API

- `POST /api/chat` with `{ "message": "...", "clientId"?: "...", "conversationId"?: "..." }` returns `{ reply, source?, conversationId? }`.
- `GET /api/conversations` with header `x-client-id` lists this browser's chats. Add `?id=<uuid>` to load one chat's messages.

## Known limitations

- **Keyword lookup only.** `find_occupation` matches against occupation titles. A job spelled differently from its O\*NET title can fail (for example "data analyst" has no O\*NET title; the closest is "Data Scientists"). The broader-keyword retry helps, but true synonym and meaning based matching would need embeddings (semantic search), which is a planned future upgrade.
- **No pay data.** The loaded tables do not include wages, so the bot says it has no salary information rather than inventing a figure.
- **History is per browser, not per user.** There is no login. Saved chats are tied to a browser id, so clearing site data loses the list.
- **Prompt based safety.** The system prompt makes the model stay on task and refuse jailbreaks, but a system prompt is a strong first layer, not a guarantee.
- **HTTPS comes from the host, not this code.** The server's own call to OpenRouter is HTTPS (the URL is `https://`), but the browser to server leg is encrypted only once the app is deployed to a host that serves it over HTTPS. Running locally it is plain HTTP on `localhost`, which is safe only because that traffic never leaves the machine.

## Data source and attribution

This application incorporates information from the **O\*NET 31.1 Database** by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) license. O\*NET® is a trademark of USDOL/ETA. See the [O\*NET Resource Center license](https://www.onetcenter.org/license_db.html) for details.

This attribution is a condition of the license. Please keep it.
