# dvoriste.xyz

Karchiho hlavná stránka: kto som, moje stránky s dostupnosťou za 30 dní a projekty. Na `/stroje` je pre každého
Wikipédia strojov: článok o každom počítači (`src/wiki.ts`, texty a tabuľky v `src/wiki/`). Po prihlásení menom a heslom
(`/stroje/zive`) aj živé zaťaženie mojich strojov a všetky ich procesy (bežiace, naplánované, s chybou; ten istý zoznam ako Automatizácie vo Wefte) z Prehľadu dvora na asuse,
a na `/stroje/disky` čo zapĺňa disky (časti stroja slovami, priečinky podľa veľkosti, najväčšie súbory) a hľadanie súboru
na všetkých strojoch. Spolu je to jedna appka po anglicky (Karchi, 2. 1. 2027; slová zo zberača prekladá `src/words.ts`) s časťami Overview, Load, Processes, Storage, Tokens, Proxy a Websites (Ctrl+1 až 7,
hľadanie Ctrl+K); na x270 ako appka Fleet (`karchi-stroje` v karchi-os). Vyzerá ako Columbia, prehľad strojov Bena Davisa
(Karchi, 2. 1. 2027): stránky skladá `src/app.ts`, vzhľad je `static/stroje.css`, ikony a farba každého stroja `src/ikony.ts`.
Hlavná stránka a encyklopédia majú svoj vzhľad. Čo vyžaduje pozornosť, počíta `src/attention.ts` (hranice diskov, RAM,
výpadku, zálohy a zberu), obsadené miesto všade `src/volumes.ts`, tokeny a proxy `src/ai.ts`. Kľúče proxy ostávajú na asuse, zberač posiela len stav a čísla.

- Beží na `hp` ako `systemctl --user` služba `dvoriste-web` na `127.0.0.1:8096`, za tunelom `dell-spevnik`.
- Keď hp vypadne, weby na čítanie prevezme `e540`: `zastup/`.
- Node 24, nie Bun: Celeron T3000 v hp nemá SSE4.2, ktoré Bun potrebuje. Klienta `/stroje/zive` skladá Bun pri nasadení.
- Dostupnosť: každú minútu jedna požiadavka na každú stránku, SQLite `~/dvoriste/data/uptime.sqlite`, 90 dní.
- Zoznam súborov zostavuje Dell päťkrát denne cez `subory.timer`. Číta po jednom domovské priečinky asusu, dellu, e540,
  x270 a hp (tam aj `/srv`). Výsledok pošle na hp do `~/dvoriste/data/subory.sqlite`. Pri výpadku ostane posledný zoznam.
  HP sa na ostatné stroje neprihlasuje. Pri inštalácii z koreňa repa spusti na asuse tieto príkazy.

  ```sh
  ssh dell 'mkdir -p ~/.local/share/dvoriste ~/.config/systemd/user && mkdir -pm700 ~/.local/state/subory'
  rsync -aR zber/subory.ts src/key.ts dell:.local/share/dvoriste/
  rsync -a zber/subory.{service,timer} dell:.config/systemd/user/
  # Pri presune prevezmi aj posledný zoznam spiaceho notebooku. Pri prvej inštalácii bez zoznamu tento krok vynechaj.
  ssh dell 'umask 077; test -f ~/.local/state/subory/subory.sqlite || rsync -a --chmod=F600 hp:dvoriste/data/subory.sqlite ~/.local/state/subory/'
  ssh dell 'systemctl --user daemon-reload && systemctl --user enable --now subory.timer && systemctl --user start subory'
  # Po úspešnom prenose skontroluj päť strojov na webe a vypni starý časovač, ak ešte beží.
  ssh hp 'systemctl --user disable --now subory.timer'
  ```
- Disky meria Dell päťkrát denne cez `disky.timer` (`zber/disky.ts`): na každom stroji naraz `du` cez celé vnútorné disky
  vrátane systému a skrytých priečinkov (na e540 aj Windows, len na čítanie), všetko od 1 MB. Asi 40 sekúnd. Bez hesla
  správcu na x270 ostanú niektoré systémové priečinky ako „Nerozpísané“. Mená častí sú v `zber/casti.ts`. Inštalácia:

  ```sh
  rsync -aR zber/disky.ts zber/casti.ts src/key.ts dell:.local/share/dvoriste/
  rsync -a zber/disky.{service,timer} dell:.config/systemd/user/
  ssh dell 'systemctl --user daemon-reload && systemctl --user enable --now disky.timer && systemctl --user start disky'
  ```
- Limity AI plánov: `zber/limity.ts` na hp raz denne (časovač `limity.timer`) prečíta ModelDial a BenchLM a do
  `~/dvoriste/data/limity.xml` pridá položku, keď sa niečo zmenilo. Je na `/static/limity.xml`, číta ju Feed vo Wefte.
  Inštalácia na hp: `cp ~/dvoriste/zber/limity.{service,timer} ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now limity.timer`.
- Spevník ostáva na tej istej adrese: Apache na hp (`/etc/apache2/sites-available/spevnik.conf`) posiela sem len
  `/`, `/static/…`, `/stroje…` a `/robots.txt`, všetko ostatné obslúži spevník sám (jeho začiatok je `/index.php`).

```sh
bun install && bun run check   # typy
./deploy.sh                    # build, rsync na hp, reštart
```

Meno a heslo pre `/stroje/zive` nastavíš z ktoréhokoľvek svojho stroja v tailnete na
http://<Tailscale adresa hp>:8088/stroje/heslo (staré heslo netreba, slúži aj pri zabudnutom), po prihlásení cez
„Zmeniť heslo“ v menu účtu vpravo hore, alebo na hp príkazom `node src/heslo.ts <meno>`. Na hp sa uloží len hash do
`data/login.json` a všetky prihlásenia sa odhlásia.

Appka Stroje na x270 otvára `http://<Tailscale adresa hp>:8088/stroje/vstup`: stroju z `TRUSTED_PEERS` (Tailscale adresa
v službe `dvoriste-web` na hp) dá server jednorazový lístok na minútu a ten ho na dvoriste.xyz prihlási bez hesla.

Po piatich zlých pokusoch z jednej adresy čaká tá adresa 15 minút. Prihlásenie platí 30 dní.

Stránku pridáš v `src/sites.ts` (`open: false` = len na `/stroje/zive`). Projekty sú verejné repá z GitHubu (`src/repos.ts`,
každú hodinu); slovenský popis nového repa patrí do `ABOUT` tam, profily do `PROFILES` v `src/pages.ts`.
