# Zástup: e540 za hp

Weby bežia na `hp`. Keď Cloudflare stratí spojenie s hp, prevezme ich `e540`, a keď je hp späť, sám skončí.

- **Kópia** (`zastup-kopia.timer`, každých 30 minút): priečinky webov, ich SQLite, MariaDB `songbook` a token tunela
  z hp do `/srv/zastup/kopia`. Zoznam webov sa číta zo služieb `systemctl --user` na hp, takže nový web (Node s `PORT`
  alebo `http.server`) pribudne sám. `esyst-social` (Docker, eSYST) sa nekopíruje.
- **Stráž** (`zastup.service`): každých 10 s sa pýta verejných adries. Tri odpovede 530 po sebe znamenajú, že k tunelu
  nie je pripojený nikto; vtedy spustí kópiu a vlastný `cloudflared`. Skúška 25. 12. 2026: weby stáli 43 s.
  Pri skutočnej strate siete k tomu treba prirátať čas, kým si to všimne Cloudflare.
- **Len na čítanie**: `front.ts` ukladanie odmietne (503 s vysvetlením), lebo zmena by sa na hp nedostala.
- **Skúška** (`zastup-skuska.timer`, 04:40): spustí kópiu bez tunela, opýta sa každého webu a skončí. Keď niečo
  nejde alebo je kópia staršia než 6 hodín, služba `zastup-skuska` ostane v chybe.
- Weby bežia ako používateľ `weby` bez domovských priečinkov, Tailscale a siete, takže sa nič nepošle dvakrát.
- `weft.dvoriste.xyz` beží na asuse. Jeho Caddy (`~/matrix-spike/web/Caddyfile`, port 3482) musí mať adresu e540
  v `remote_ip`.
- Nepomôže proti výpadku prúdu ani internetu doma, oba stroje sú na tom istom routeri.

```sh
./nasad.sh                              # inštalácia aj aktualizácia na e540
ssh e540 journalctl -u zastup           # kedy prevzal a vrátil
ssh e540 sudo zastup skuska             # skúška hneď
ssh e540 sudo systemctl stop zastup     # vypnúť stráž (napr. pri dlhej odstávke hp zámerne bez webov)
```
