// Set the password of an existing account, e.g. one made back when sign-in
// used emailed links.
//
//   npm run set-password -- <email>
//
// The password is typed at the prompt (not shown) and never printed.

import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { createAdminClient } from "../src/lib/supabase/admin";

function ask(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!email) throw new Error("Usage: npm run set-password -- <email>");

  const supabase = createAdminClient();
  let userId: string | undefined;
  for (let page = 1; !userId; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (data.users.length < 200) break;
  }
  if (!userId) {
    throw new Error(`No account for ${email}. Sign in on the login page to create one.`);
  }

  const password = await ask("New password: ");
  if (password.length < 8 || password.length > 72) {
    throw new Error("Use 8 to 72 characters.");
  }
  if ((await ask("Confirm password: ")) !== password) {
    throw new Error("The passwords don't match.");
  }

  const { error } = await supabase.auth.admin.updateUserById(userId, { password });
  if (error) throw error;
  console.log(`Password set for ${email}.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
