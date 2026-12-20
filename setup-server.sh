#!/usr/bin/env bash
# STQ bot - one-time setup on an Ubuntu server (run as root).
# Usage:  bash setup-server.sh <git-repo-url>
set -euo pipefail
REPO="${1:-}"
DIR=/opt/stq-bot

echo "== 1/5 System packages =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
# Small servers: add 2 GB swap so the card renderer never runs out of memory.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
timedatectl set-timezone Asia/Riyadh || true

# Security: the bot needs no open ports. Allow only SSH, block everything else,
# ban repeated wrong logins, and install security updates automatically.
apt-get install -y ufw fail2ban unattended-upgrades
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "== 2/5 Bot code =="
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
elif [ -n "$REPO" ]; then
  git clone "$REPO" "$DIR"
elif [ ! -f "$DIR/package.json" ]; then
  echo "Give the repository address: bash setup-server.sh https://github.com/USER/stq-bot.git"; exit 1
fi
cd "$DIR"

echo "== 3/5 Packages and browser =="
npm install --omit=dev
npx playwright install --with-deps chromium

echo "== 4/5 Keys =="
if [ ! -f .env ]; then
  echo "Paste each key and press Enter (keys are not shown while typing)."
  read -rsp "X Client ID: " a; echo
  read -rsp "X Client Secret: " b; echo
  read -rsp "Claude API key: " e; echo
  read -rp  "ntfy topic name (same as in the phone app): " f
  cat > .env <<ENV
X_CLIENT_ID=$a
X_CLIENT_SECRET=$b
X_REDIRECT_URI=http://localhost:3000/callback
ANTHROPIC_API_KEY=$e
NTFY_TOPIC=$f
DRY_RUN=true
ENV
  chmod 600 .env
fi

if [ ! -f data/x-oauth2.json ]; then
  echo
  echo "== Connect the X account (one time) =="
  node src/x-login.js || echo "X login not finished - run: stq x-login"
fi

echo "== 5/5 Service (starts automatically, restarts if it stops) =="
cat > /etc/systemd/system/stq-bot.service <<SVC
[Unit]
Description=STQ news bot
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=$DIR
ExecStart=$(command -v node) src/bot.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
SVC
systemctl daemon-reload
systemctl enable --now stq-bot
sleep 3
systemctl --no-pager status stq-bot | head -5

cat > /usr/local/bin/stq <<'CMD'
#!/usr/bin/env bash
# Short commands for the STQ bot
cd /opt/stq-bot
case "$1" in
  test)    node src/test-feeds.js ;;
  log)     journalctl -u stq-bot -n 80 -f ;;
  restart) systemctl restart stq-bot && echo restarted ;;
  stop)    systemctl stop stq-bot && echo stopped ;;
  start)   systemctl start stq-bot && echo started ;;
  live)    sed -i 's/^DRY_RUN=.*/DRY_RUN=false/' .env && systemctl restart stq-bot && echo "LIVE: posting to X" ;;
  dry)     sed -i 's/^DRY_RUN=.*/DRY_RUN=true/' .env && systemctl restart stq-bot && echo "TEST MODE: not posting" ;;
  update)  git pull --ff-only && npm install --omit=dev && systemctl restart stq-bot && echo updated ;;
  keys)    nano .env && systemctl restart stq-bot ;;
  x-login) node src/x-login.js && systemctl restart stq-bot ;;
  config)  nano config.json && systemctl restart stq-bot ;;
  cost)    node src/cost.js ;;
  *) echo "stq test | log | cost | x-login | live | dry | restart | stop | start | update | keys | config" ;;
esac
CMD
chmod +x /usr/local/bin/stq

echo
echo "Done. The bot is running in TEST mode (nothing is posted)."
echo "  stq test   -> check feeds and keys"
echo "  stq log    -> watch what the bot does (Ctrl+C to exit)"
echo "  stq live   -> start posting to X for real"
