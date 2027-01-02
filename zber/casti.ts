// Plain names for what is on a disk: the first rule whose pattern is the whole path of a folder names it and everything
// in it, until a folder deeper down has its own name. What no rule names is SYSTEM (outside the home) or OTHER (in it).
// "~" is the home.
export const SYSTEM = "Systém";
export const OTHER = "Ostatné v domove";

const rule = (name: string, ...paths: string[]): [string, RegExp] => [name, new RegExp(`^(?:${paths.join("|")})$`, "iu")];

export const RULES: [string, RegExp][] = [
  rule("Windows", "Windows"),
  rule("Konverzácie a T3 Code", "~/\\.(?:t3|claude|codex|gemini|opencode|gstack|hermes|cursor)", "~/\\.config/t3code[^/]*",
    "~/konverzacie", "~/t3-db-zaloha[^/]*", "~/\\.po-instalacii-t3os", "~/\\.local/share/(?:t3[^/]*|claude|opencode)"),
  rule("Zálohy", "~/zaloha[^/]*", "~/\\.local/share/weft-zaloha", "/srv/zaloha[^/]*", "/var/lib/zaloha[^/]*", "/root/stary-system",
    "/root/\\.cache/restic", "~/[^/]+-zaloha[^/]*"),
  rule("Správy", "~/weft", "~/matrix-spike", "~/\\.config/(?:Správy|BeeperTexts)", "~/osobné/Weft správy", "~/\\.local/share/weft"),
  rule("Hudba a zvuk", "~/(?:music|hudba|dvoriste-audio|spevnik-audio|osobné/hudba)", "~/\\.local/share/music[^/]*",
    "~/projects/karchi-hudba", "~/\\.cache/garbage2-hudba"),
  rule("Fotky a videá", "~/(?:videos|pictures|[^/]+-fotky|osobné/(?:videá|fotky|obrázky))", "~/(?:exports|imports)"),
  rule("Škola", "~/(?:school|škola|Obhajoba práce)"),
  rule("Hry", "~/\\.local/share/Steam", "~/(?:games|hry)"),
  rule("Virtuálne počítače a kontajnery", "/var/lib/(?:machines|docker|containerd|containers|libvirt|github-[^/]+)", "~/(?:vm|omega)",
    "~/\\.local/share/containers", "~/\\.cache/smolvm", "~/\\.android"),
  rule("Dočasné súbory", "~/\\.cache", "/var/cache", "/tmp", "/var/tmp", "~/\\.npm", "~/go/pkg", "~/downloads"),
  rule("Projekty", "~/(?:projects|code|work|worktrees|\\.work|songbook|partsheet|dvoriste[^/]*)", "/srv/spevnik[^/]*"),
  rule("Programy", "/usr", "/opt", "/snap", "/var/lib/(?:snapd|flatpak)", "~/(?:go|android)", "~/\\.(?:bun|cargo|rustup|local/bin|vscode)",
    "~/\\.local/share/(?:pnpm|mise|uv|flatpak|onlyoffice)"),
  rule("Denníky systému", "/var/log"),
];
