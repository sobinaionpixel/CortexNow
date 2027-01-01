#!/usr/bin/env bash
# Restores a database backup into an EMPTY database, and optionally the uploads.
# It never drops or overwrites a database that already has tables.
# Usage: cortex-restore.sh <db-*.sql.gz> <database> [<uploads-*.tar.gz> <folder>]
# MySQL login: MYSQL_ADMIN_DEFAULTS_FILE if set, otherwise the current user (run with sudo).
set -euo pipefail
umask 077

[ "$#" -eq 2 ] || [ "$#" -eq 4 ] || { sed -n '2,5p' "$0" >&2; exit 2; }
dump="$1"; target="$2"
[[ "$target" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Invalid database name." >&2; exit 2; }
login=()
[ -n "${MYSQL_ADMIN_DEFAULTS_FILE:-}" ] && login=(--defaults-extra-file="$MYSQL_ADMIN_DEFAULTS_FILE")
sql() { mysql "${login[@]}" --batch --skip-column-names "$@"; }

gzip -t "$dump"
sums="$(dirname "$dump")/$(basename "$dump" .sql.gz | sed 's/^db-/sha256-/').txt"
if [ -f "$sums" ]; then
  ( cd "$(dirname "$dump")" && sha256sum --check --ignore-missing "$(basename "$sums")" )
fi

tables="$(sql -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$target'" | tr -d '\r')"
[ "$tables" = "0" ] || { echo "Database '$target' already has $tables tables. Restore into an empty database." >&2; exit 1; }

if [ "$#" -eq 4 ]; then
  folder="$4"
  mkdir -p "$folder"
  [ -z "$(ls -A "$folder")" ] || { echo "Folder '$folder' is not empty." >&2; exit 1; }
fi

sql -e "CREATE DATABASE IF NOT EXISTS \`$target\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
gzip -cd "$dump" | sql "$target"
if [ "$#" -eq 4 ]; then
  tar -xzf "$3" -C "$folder"
fi

echo "Restored into '$target'. Tables: $(sql -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$target'" | tr -d '\r')"
