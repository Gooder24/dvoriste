// Sets the name and password for /stroje: `node src/heslo.ts <meno> < súbor_s_heslom` (or type it and press Ctrl+D).
// Only a scrypt hash is written, to data/login.json (or the folder of $DB); every open session ends.
import { writeFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import { dataDirOf, loginPath, newLogin } from "./auth.ts";

const user = process.argv[2]?.trim();
const password = (await text(process.stdin)).replace(/\r?\n$/, "");
if (!user || password.length < 8) {
  console.error("Použitie: node src/heslo.ts <meno> < heslo (aspoň 8 znakov)");
  process.exit(1);
}
const file = loginPath(dataDirOf(process.env.DB ?? "data/uptime.sqlite"));
writeFileSync(file, JSON.stringify(await newLogin(user, password)) + "\n", { mode: 0o600 });
console.log(`Prihlásenie pre ${user} uložené v ${file}.`);
