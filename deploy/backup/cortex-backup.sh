#!/usr/bin/env bash
# Backs up the CortexNow database and uploaded files, copies both to Cloudflare R2
# and removes old copies. Settings come from a root-only file (backup.env.example).
# Usage: cortex-backup.sh [settings-file]      default: /etc/cortexnow/backup.env
set -euo pipefail
umask 077

CONFIG="${1:-/etc/cortexnow/backup.env}"
# shellcheck disable=SC1090
source "$CONFIG"
: "${DB_NAME:?}" "${MYSQL_DEFAULTS_FILE:?}" "${UPLOADS_DIR:?}" "${BACKUP_DIR:?}" "${R2_REMOTE:?}"
LOCAL_KEEP_DAYS="${LOCAL_KEEP_DAYS:-7}"
REMOTE_KEEP_DAYS="${REMOTE_KEEP_DAYS:-30}"

log() { echo "$(date -u +%FT%TZ) $*"; }
trap 'log "BACKUP FAILED (line $LINENO)" >&2' ERR

mkdir -p "$BACKUP_DIR"
if command -v flock >/dev/null; then
  exec 9>"$BACKUP_DIR/.lock"
  flock -n 9 || { log "Another backup is running." >&2; exit 1; }
fi

stamp="$(date -u +%Y%m%d-%H%M%S)"
db="db-$stamp.sql.gz"
files="uploads-$stamp.tar.gz"
sums="sha256-$stamp.txt"
# Half-written files left by an earlier run that failed.
find "${BACKUP_DIR:?}" -maxdepth 1 -type f -name '*.part' -delete

# --single-transaction gives a consistent copy without stopping the app.
mysqldump --defaults-extra-file="$MYSQL_DEFAULTS_FILE" \
  --single-transaction --quick --triggers --hex-blob --no-tablespaces --set-gtid-purged=OFF \
  "$DB_NAME" | gzip -9 > "$BACKUP_DIR/$db.part"
gzip -cd "$BACKUP_DIR/$db.part" | tail -n 3 | grep -q 'Dump completed' || { log "The database dump is incomplete." >&2; exit 1; }
mv "$BACKUP_DIR/$db.part" "$BACKUP_DIR/$db"

tar -czf "$BACKUP_DIR/$files.part" -C "$UPLOADS_DIR" .
mv "$BACKUP_DIR/$files.part" "$BACKUP_DIR/$files"

( cd "$BACKUP_DIR" && sha256sum "$db" "$files" > "$sums" )

for name in "$db" "$files" "$sums"; do
  rclone copyto "$BACKUP_DIR/$name" "$R2_REMOTE/$name"
done

# Old copies go only after today's have been uploaded.
find "${BACKUP_DIR:?}" -maxdepth 1 -type f \( -name 'db-*' -o -name 'uploads-*' -o -name 'sha256-*' \) -mtime +"$LOCAL_KEEP_DAYS" -delete
if [ "$REMOTE_KEEP_DAYS" -gt 0 ]; then
  rclone delete "$R2_REMOTE" --min-age "${REMOTE_KEEP_DAYS}d" --include 'db-*' --include 'uploads-*' --include 'sha256-*'
fi

log "Backup complete: $db, $files"
