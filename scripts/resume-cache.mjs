// Resume parse cache for Claude sessions and the daily job.
//
// A Claude session reads the PDFs itself (no API key needed), so this script only
// moves files and text in and out of Supabase. Uses the service role key.
//
//   node --env-file=.env.local scripts/resume-cache.mjs pending [outDir]
//     Downloads every resume whose file hash has no cached parse yet.
//     Prints one JSON line per file: {user_id, sha256, file}.
//
//   node --env-file=.env.local scripts/resume-cache.mjs save <user_id> <sha256> <textFile>
//     Stores the parsed text. Only applies if the profile still has that hash,
//     so a parse of an old file never overwrites a newer upload.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (e.g. in .env.local).");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const MAX_TEXT = 100_000;

async function pending(outDir = ".resume-cache") {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, resume_path, resume_sha256, resume_parsed_sha256")
    .not("resume_sha256", "is", null);
  if (error) throw error;

  const todo = data.filter((p) => p.resume_path && p.resume_sha256 !== p.resume_parsed_sha256);
  if (todo.length === 0) {
    console.error("Nothing to parse. All resumes are cached.");
    return;
  }

  await mkdir(outDir, { recursive: true });
  for (const p of todo) {
    const { data: blob, error: dlError } = await supabase.storage
      .from("resumes")
      .download(p.resume_path);
    if (dlError) {
      console.error(`Could not download ${p.resume_path}: ${dlError.message}`);
      continue;
    }
    const file = path.resolve(outDir, `${p.id}-${p.resume_sha256.slice(0, 12)}.pdf`);
    await writeFile(file, Buffer.from(await blob.arrayBuffer()));
    console.log(JSON.stringify({ user_id: p.id, sha256: p.resume_sha256, file }));
  }
}

async function save(userId, sha256, textFile) {
  if (!userId || !/^[0-9a-f]{64}$/.test(sha256 ?? "") || !textFile) {
    console.error("Usage: save <user_id> <sha256> <textFile>");
    process.exit(1);
  }
  const text = (await readFile(textFile, "utf8")).trim().slice(0, MAX_TEXT);
  if (!text) {
    console.error("Text file is empty.");
    process.exit(1);
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({
      resume_text: text,
      resume_parsed_sha256: sha256,
      resume_parsed_at: new Date().toISOString(),
    })
    .eq("id", userId)
    .eq("resume_sha256", sha256)
    .select("id");
  if (error) throw error;
  if (data.length === 0) {
    console.error("Not saved: the profile has a different file now. Run pending again.");
    process.exit(2);
  }
  console.error(`Saved ${text.length} characters for ${userId}.`);
}

const [command, ...args] = process.argv.slice(2);
if (command === "pending") await pending(...args);
else if (command === "save") await save(...args);
else {
  console.error("Commands: pending [outDir] | save <user_id> <sha256> <textFile>");
  process.exit(1);
}
