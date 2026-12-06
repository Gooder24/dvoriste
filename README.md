# dvoriste.xyz

Karchiho hlavná stránka: kto som, moje stránky s dostupnosťou za 30 dní a projekty. Po prihlásení menom a heslom
(`/stroje`) aj živé zaťaženie mojich strojov a všetky ich procesy (bežiace, naplánované, s chybou; ten istý zoznam ako Automatizácie vo Wefte) z Prehľadu dvora na asuse,
a ktoré súbory sú na ktorom stroji (strom priečinkov s veľkosťami a hľadanie podľa mena).

- Beží na `hp` ako `systemctl --user` služba `dvoriste-web` na `127.0.0.1:8096`, za tunelom `dell-spevnik`.
- Node 24, nie Bun: Celeron T3000 v hp nemá SSE4.2, ktoré Bun potrebuje. Klienta `/stroje` skladá Bun pri nasadení.
- Dostupnosť: každú minútu jedna požiadavka na každú stránku, SQLite `~/dvoriste/data/uptime.sqlite`, 90 dní.
- Súbory: `zber/subory.ts` (Bun) na asuse päťkrát cez deň (časovač `subory.timer`) prejde cez ssh domovský priečinok
  asusu, dellu, e540, x270 a hp (na hp aj `/srv`) a pošle zoznam na hp do `~/dvoriste/data/subory.sqlite`; nočná
  záloha ho vynecháva, ďalší zber ho spraví znova. Inštalácia na asuse:
  `cp zber/subory.{service,timer} ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now subory.timer`,
  hneď: `systemctl --user start subory`, vypnutie: `systemctl --user disable --now subory.timer`.
- Spevník ostáva na tej istej adrese: Apache na hp (`/etc/apache2/sites-available/spevnik.conf`) posiela sem len
  `/`, `/static/…`, `/stroje…` a `/robots.txt`, všetko ostatné obslúži spevník sám (jeho začiatok je `/index.php`).

```sh
bun install && bun run check   # typy
./deploy.sh                    # build, rsync na hp, reštart
```

Meno a heslo pre `/stroje` nastavíš z ktoréhokoľvek svojho stroja v tailnete na
http://100.76.154.64:8088/stroje/heslo (staré heslo netreba, slúži aj pri zabudnutom), po prihlásení cez
„Zmeniť heslo“ na `/stroje`, alebo na hp príkazom `node src/heslo.ts <meno>`. Na hp sa uloží len hash do
`data/login.json` a všetky prihlásenia sa odhlásia.

Po piatich zlých pokusoch z jednej adresy čaká tá adresa 15 minút. Prihlásenie platí 30 dní.

Stránku pridáš v `src/sites.ts` (`open: false` = len na `/stroje`). Projekty sú verejné repá z GitHubu (`src/repos.ts`,
každú hodinu); slovenský popis nového repa patrí do `ABOUT` tam, profily do `PROFILES` v `src/pages.ts`.
