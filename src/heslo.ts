// Sets the name and password for /stroje: `node src/heslo.ts <meno>` asks for it without showing it
// (or `node src/heslo.ts <meno> < súbor_s_heslom`).
// Only a scrypt hash is written, to data/login.json (or the folder of $DB); every open session ends.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { dataDirOf, loginPath, newLogin } from "./auth.ts";

const user = process.argv[2]?.trim();
async function typed() {
  process.stdout.write("Heslo: ");
  spawnSync("stty", ["-echo"], { stdio: "inherit" });
  try {
    for await (const line of createInterface({ input: process.stdin })) return line;
    return "";
  } finally {
    spawnSync("stty", ["echo"], { stdio: "inherit" });
    process.stdout.write("\n");
  }
}
const password = process.stdin.isTTY ? await typed() : (await text(process.stdin)).replace(/\r?\n$/, "");
if (!user || password.length < 8) {
  console.error("Použitie: node src/heslo.ts <meno> < heslo (aspoň 8 znakov)");
  process.exit(1);
}
const file = loginPath(dataDirOf(process.env.DB ?? "data/uptime.sqlite"));
writeFileSync(file, JSON.stringify(await newLogin(user, password)) + "\n", { mode: 0o600 });
console.log(`Prihlásenie pre ${user} uložené v ${file}.`);
