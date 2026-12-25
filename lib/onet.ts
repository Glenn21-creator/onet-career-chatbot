import { sql } from "@/lib/db";

// ---- Tool 1: find_occupation --------------------------------------------
// Turn a keyword like "nurse" into matching O*NET occupations. The model
// passes the keyword; the server runs the SQL. We return a few matches so the
// model can pick the closest one.

export type Occupation = { code: string; title: string };

export async function findOccupation(keyword: string): Promise<Occupation[]> {
  const term = `%${keyword.trim()}%`;
  const rows = await sql<Occupation[]>`
    SELECT onetsoc_code AS code, title
    FROM occupation_data
    WHERE title ILIKE ${term}
    ORDER BY LENGTH(title)
    LIMIT 5`;
  return rows.map((r) => ({ code: r.code, title: r.title }));
}

// ---- Tool 2: get_occupation_details -------------------------------------
// Given one occupation code, pull its top skills, top knowledge areas, and
// core tasks. Skills and knowledge store coded element ids, so we JOIN the
// content_model_reference table to swap each code for its readable name.
// We keep only the Importance score (scale 'IM') and the highest-rated rows.

export type RankedItem = { name: string; importance: number };

export type OccupationDetails = {
  found: boolean;
  code?: string;
  title?: string;
  skills?: RankedItem[];
  knowledge?: RankedItem[];
  tasks?: string[];
};

export async function getOccupationDetails(code: string): Promise<OccupationDetails> {
  const occ = await sql<{ code: string; title: string }[]>`
    SELECT onetsoc_code AS code, title
    FROM occupation_data
    WHERE onetsoc_code = ${code}
    LIMIT 1`;

  if (occ.length === 0) return { found: false };

  const skills = await sql<{ name: string; importance: string }[]>`
    SELECT cmr.element_name AS name, es.data_value AS importance
    FROM essential_skills es
    JOIN content_model_reference cmr ON es.element_id = cmr.element_id
    WHERE es.onetsoc_code = ${code} AND es.scale_id = 'IM'
    ORDER BY es.data_value DESC
    LIMIT 8`;

  const knowledge = await sql<{ name: string; importance: string }[]>`
    SELECT cmr.element_name AS name, k.data_value AS importance
    FROM knowledge k
    JOIN content_model_reference cmr ON k.element_id = cmr.element_id
    WHERE k.onetsoc_code = ${code} AND k.scale_id = 'IM'
    ORDER BY k.data_value DESC
    LIMIT 8`;

  const tasks = await sql<{ task: string }[]>`
    SELECT task
    FROM task_statements
    WHERE onetsoc_code = ${code} AND task_type = 'Core'
    ORDER BY incumbents_responding DESC NULLS LAST
    LIMIT 10`;

  return {
    found: true,
    code: occ[0].code,
    title: occ[0].title,
    skills: skills.map((s) => ({ name: s.name, importance: Number(s.importance) })),
    knowledge: knowledge.map((k) => ({ name: k.name, importance: Number(k.importance) })),
    tasks: tasks.map((t) => t.task),
  };
}
