// Deploy Bro Fighters to Cloudflare (the dedicated Bro Fighters account).
//
//   npm run deploy:cf            -> game (play Worker) + home page
//   npm run deploy:cf -- game    -> game only
//   npm run deploy:cf -- home    -> home page only
//
// Game: https://brofighters.galvingames.workers.dev   (Worker "brofighters", static assets in dist-cf/)
// Old home: https://brofighters.pages.dev      (Pages "brofighters", forwards to the game; cloudflare/home/)
// Real home: https://galvingames.pages.dev     (Galvin Games hub, NOT in this repo, not deployed here)
//
// Uses the project-local login in .cf-auth/ so this never touches the PC's
// global wrangler login (the Jio Kaki account). See ONLINE.md "Deploy login".
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ACCOUNT_ID = "6507bfd54bc46f68f29788feac4d319d";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const authDir = path.join(root, ".cf-auth");

if (!existsSync(authDir)) {
  console.error("No Bro Fighters Cloudflare login found (.cf-auth/). See ONLINE.md 'Deploy login'.");
  process.exit(1);
}

const env = { ...process.env, XDG_CONFIG_HOME: authDir, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID };
const which = process.argv[2] ?? "all";

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd: root, env, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error(`\nFAILED: ${cmd} ${args.join(" ")} (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
}

if (which === "all" || which === "game") {
  // GitHub Pages serves under /brofighters/; Cloudflare serves at the root.
  run("npx", ["tsc", "--noEmit"]);
  run("npx", ["tsc", "-p", "tsconfig.worker.json"]);
  run("npx", ["vite", "build", "--base=/", "--outDir", "dist-cf", "--emptyOutDir"]);
  run("npx", ["wrangler", "deploy"]);
}
if (which === "all" || which === "home") {
  run("npx", ["wrangler", "pages", "deploy", "cloudflare/home", "--project-name", "brofighters", "--branch", "main", "--commit-dirty=true"]);
}
console.log("\nDone. Game: https://brofighters.galvingames.workers.dev  Forwarder: https://brofighters.pages.dev  Hub (not deployed here): https://galvingames.pages.dev");
