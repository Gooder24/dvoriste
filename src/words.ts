// The app is in English (Karchi, 2 January 2027), while the collector on asus writes Slovak words that Weft shows too, and
// the disk scan on dell names its parts in Slovak. What they send is put into English here; names that Karchi gave to
// his tasks, projects and files stay as they are. Used by the server and the browser, so no I/O.
const WORDS: Record<string, string> = {
  // results of a run
  "úspech": "success", "chyba": "error", "beží": "running", "prerušené": "interrupted", "zrušené": "cancelled",
  // AI account of a process
  "áno": "yes", "bez predplatného": "no subscription", "účet nie je v konfigurácii": "account not in the configuration",
  // CLIProxyAPI
  "chýba nastavenie": "its settings are missing", "odmietla kľúč": "it refused the key", "vrátila chybu": "it returned an error", "neodpovedá": "it does not answer",
  // tokens
  "bez projektu": "no project", "iné": "other",
  // parts of a disk (zber/casti.ts)
  "Systém": "System", "Ostatné v domove": "Other in home", "Konverzácie a T3 Code": "Conversations and T3 Code", "Zálohy": "Backups", "Správy": "Messages",
  "Hudba a zvuk": "Music and audio", "Fotky a videá": "Photos and videos", "Škola": "School", "Hry": "Games",
  "Virtuálne počítače a kontajnery": "Virtual machines and containers", "Dočasné súbory": "Temporary files", "Projekty": "Projects", "Programy": "Programs",
  "Denníky systému": "System logs",
};
export const english = (s: string) => WORDS[s] ?? s.replace(/^ostatné \((\d+)\)$/, "others ($1)");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const word = (w: string) => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, "gu");
const SCHEDULE: [RegExp, string][] = [
  [word("stále / podľa spúšťača"), "always, or when triggered"],
  [word("stále / podľa politiky reštartu"), "always, by its restart policy"],
  [/každú hodinu od (\S+) do (\S+)/gu, "hourly from $1 to $2"],
  [word("každú hodinu"), "every hour"], [word("každú minútu"), "every minute"], [word("každých"), "every"],
  [word("od konca behu"), "after the last run ended"], [word("po štarte"), "after the start"], [word("po zapnutí"), "after it is turned on"],
  [word("v mesiaci"), "of the month"], [word("denne"), "daily"], [word("raz"), "once"], [word("po–pi"), "Mon–Fri"], [word("až"), "to"],
  [word("pondelok"), "Monday"], [word("utorok"), "Tuesday"], [word("streda"), "Wednesday"], [word("štvrtok"), "Thursday"],
  [word("piatok"), "Friday"], [word("sobota"), "Saturday"], [word("nedeľa"), "Sunday"],
];
/** When a process runs: "denne 06:15" is "daily 06:15", a systemd or cron expression stays. */
export const schedule = (s: string) =>
  SCHEDULE.reduce((a, [from, to]) => a.replace(from, to), s)
    .replace(/(\d{1,2})\. (\d{1,2})\. (\d{4})/g, (all, d, m, y) => (MONTHS[m - 1] ? `${d} ${MONTHS[m - 1]} ${y}` : all));
