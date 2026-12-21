#!/bin/bash
# Second account (football, @STQ_fc) on the same server: a second copy of the bot in /opt/stq-sport.
# Same code, same X app and keys; its own settings (config.sport.json), X login, Telegram login, notifications and data.
# Run once as root:  bash /opt/stq-bot/setup-sport.sh
set -e
SRC=/opt/stq-bot
DIR=/opt/stq-sport
if [ ! -d "$DIR/.git" ]; then git clone "$(git -C $SRC remote get-url origin)" "$DIR"; fi
cd "$DIR"
git pull --ff-only
npm install --omit=dev
if [ ! -f .env ]; then
  cp "$SRC/.env" .env
  setv() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
  MAIN_TOPIC=$(grep '^NTFY_TOPIC=' "$SRC/.env" | cut -d= -f2)
  setv STQ_CONFIG config.sport.json
  setv NTFY_TOPIC "${MAIN_TOPIC}-kora"
  setv DRY_RUN true
  # Its own Telegram notification bot (node src/tg-bot.js in $DIR): two bots reading one Telegram bot steal each other's button presses.
  sed -i '/^TG_BOT_TOKEN=/d;/^TG_CHAT_ID=/d' .env
  setv STQ_SERVICE stq-sport
  echo "notifications topic: ${MAIN_TOPIC}-kora"
fi
mkdir -p data
cat > /etc/systemd/system/stq-sport.service <<SVC
[Unit]
Description=STQ football bot
After=network-online.target

[Service]
WorkingDirectory=$DIR
ExecStart=$(command -v node) src/bot.js
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
SVC
cat > /usr/local/bin/kora <<'CMD'
#!/bin/bash
# Short commands for the football bot (like stq for the news bot)
cd /opt/stq-sport
case "$1" in
  test)     node src/test-feeds.js ;;
  log)      journalctl -u stq-sport -n 80 -f ;;
  restart)  systemctl restart stq-sport && echo restarted ;;
  stop)     systemctl stop stq-sport && echo stopped ;;
  start)    systemctl start stq-sport && echo started ;;
  live)     sed -i 's/^DRY_RUN=.*/DRY_RUN=false/' .env && systemctl restart stq-sport && echo "LIVE: posting to X" ;;
  dry)      sed -i 's/^DRY_RUN=.*/DRY_RUN=true/' .env && systemctl restart stq-sport && echo "TEST MODE: not posting" ;;
  update)   git pull --ff-only && npm install --omit=dev && systemctl restart stq-sport && echo updated ;;
  x-login)  node src/x-login.js && systemctl restart stq-sport ;;
  tg-login) node src/tg-login.js ;;
  tg)       shift; node src/tg.js "$@" ;;
  config)   nano config.sport.json && systemctl restart stq-sport ;;
  cost)     node src/cost.js ;;
  *) echo "kora test | log | live | dry | restart | stop | start | update | x-login | tg-login | tg find/add/list | config | cost" ;;
esac
CMD
chmod +x /usr/local/bin/kora
systemctl daemon-reload
systemctl enable stq-sport >/dev/null 2>&1
echo
echo "Done. Next:"
echo "  1) kora x-login    (log in to X as the football account, NOT @STQ_sa)"
echo "  2) kora tg-login   (Telegram login, same Telegram account is fine)"
echo "  3) kora test"
echo "  4) systemctl start stq-sport   (starts in TEST MODE: it sends you drafts, posts nothing)"
