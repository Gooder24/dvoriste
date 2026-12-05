# dvoriste.xyz

Karchiho hlavná stránka: kto som, moje stránky s dostupnosťou za 30 dní a projekty. Po prihlásení menom a heslom
(`/stroje`) aj živé zaťaženie mojich strojov z Prehľadu dvora na asuse.

- Beží na `hp` ako `systemctl --user` služba `dvoriste-web` na `127.0.0.1:8096`, za tunelom `dell-spevnik`.
- Node 24, nie Bun: Celeron T3000 v hp nemá SSE4.2, ktoré Bun potrebuje. Klienta `/stroje` skladá Bun pri nasadení.
- Dostupnosť: každú minútu jedna požiadavka na každú stránku, SQLite `~/dvoriste/data/uptime.sqlite`, 90 dní.
- Spevník ostáva na tej istej adrese: Apache na hp (`/etc/apache2/sites-available/spevnik.conf`) posiela sem len
  `/`, `/static/…`, `/stroje…` a `/robots.txt`, všetko ostatné obslúži spevník sám (jeho začiatok je `/index.php`).

```sh
bun install && bun run check   # typy
./deploy.sh                    # build, rsync na hp, reštart
```

Meno a heslo pre `/stroje` (na hp uloží len hash do `data/login.json` a odhlási všetky prihlásenia):

```sh
ssh -t hp 'cd dvoriste && node src/heslo.ts <meno>'   # napíš heslo (neukazuje sa) a Enter
```

Po piatich zlých pokusoch z jednej adresy čaká tá adresa 15 minút. Prihlásenie platí 30 dní.

Stránku pridáš v `src/sites.ts` (`open: false` = len na `/stroje`), projekt v `PROJECTS` v `src/pages.ts`.
