#!/bin/bash
# Beží na e540 ako root, spúšťa ho nasad.sh.
set -euo pipefail
cd "$1"
# PHP v tej verzii, ktorú má systém: Debian 13 má 8.4, Ubuntu 26.04 (T3 OS) 8.5.
php() { apt-cache depends php | sed -n "s/^ *Depends: php\([0-9.]*\)$/\1/p"; }
v=$(php)
[ -n "$v" ] || { apt-get update -q; v=$(php); }
if ! dpkg -s cloudflared "libapache2-mod-php$v" mariadb-server >/dev/null 2>&1; then
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" > /etc/apt/sources.list.d/cloudflared.list
  # Zamaskované počas inštalácie, aby Apache nezačal počúvať na porte 80 celej siete.
  systemctl mask apache2 mariadb
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends cloudflared apache2 "libapache2-mod-php$v" mariadb-server \
    "php$v"-{curl,gd,mbstring,mysql,xml} rsync
  systemctl unmask apache2 mariadb
fi
systemctl disable -q apache2 mariadb
id weby >/dev/null 2>&1 || useradd --system --home-dir /nonexistent --shell /usr/sbin/nologin weby
install -d -m 755 /usr/local/lib/zastup
install -d -m 711 /srv/zastup
install -d -m 700 /srv/zastup/kopia
install -m 644 zastup.ts units.ts front.ts /usr/local/lib/zastup/
echo '{"type":"module"}' > /usr/local/lib/zastup/package.json
install -m 755 "$(readlink -f /home/thinkpad-e540/.local/bin/node)" /usr/local/lib/zastup/node
printf '#!/bin/sh\nexec flock /run/zastup.lock /usr/local/lib/zastup/node /usr/local/lib/zastup/zastup.ts "$@"\n' > /usr/local/sbin/zastup
chmod 755 /usr/local/sbin/zastup
printf 'Listen 127.0.0.1:18088\n' > /etc/apache2/ports.conf
printf 'upload_max_filesize = 32M\npost_max_size = 32M\nsession.upload_progress.enabled = 0\n' > "/etc/php/$v/apache2/conf.d/90-spevnik.ini"
[ -e /etc/apache2/sites-available/zastup.conf ] || : > /etc/apache2/sites-available/zastup.conf
a2enmod -q rewrite proxy proxy_http
a2dissite -q 000-default
a2ensite -q zastup
install -d /etc/systemd/system/apache2.service.d
printf '[Service]\nIPAddressDeny=any\nIPAddressAllow=localhost\nInaccessiblePaths=-/run/tailscale\nProtectHome=yes\nNoNewPrivileges=yes\n' > /etc/systemd/system/apache2.service.d/zastup.conf
install -m 644 zastup*.service zastup*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now zastup-kopia.timer zastup-skuska.timer
systemctl enable -q zastup
systemctl restart zastup
echo nainštalované
