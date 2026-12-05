#!/bin/sh
set -eu

invalid() {
  echo "Invalid local maintenance gate configuration" >&2
  exit 78
}

canonical_path() {
  # A marker keeps command substitution from stripping filename newlines.
  resolved=$(realpath "$1" -- "$2" 2>/dev/null && printf '.') || return 1
  [ "$resolved" = "$(printf '%s\n.' "$2")" ]
}

# Trusted local callers supply a fixed command and the database it will use.
[ "$#" -ge 4 ] && [ "$3" = -- ] || invalid
case "$1" in
  shared) mode=--shared ;;
  exclusive) mode=--exclusive ;;
  *) invalid ;;
esac
database=$2
shift 3

lock=${DOBROVINKY_MAINTENANCE_LOCK:-}
configured_db=${DOBROVINKY_MAINTENANCE_DB:-}
case "$lock" in /*) ;; *) invalid ;; esac
case "$database" in /*) ;; *) invalid ;; esac
[ "$database" = "$configured_db" ] && [ "$database" != "$lock" ] || invalid
canonical_path -m "$database" || invalid
canonical_path -e "$lock" || invalid

# Trust only root-owned directories without group/world write permission.
# The writer must also lack any privilege that can replace their entries.
directory=${lock%/*}
while :; do
  directory=${directory:-/}
  [ -d "$directory" ] || invalid
  metadata=$(stat -c '%u:%a' -- "$directory") || invalid
  [ "${metadata%%:*}" = 0 ] || invalid
  permissions=${metadata#*:}
  [ "$((0$permissions & 022))" -eq 0 ] || invalid
  [ "$directory" != / ] || break
  directory=${directory%/*}
done

[ -f "$lock" ] || invalid
[ "$(stat -c '%u:%g:%a:%h' -- "$lock")" = 0:0:444:1 ] || invalid
inode=$(stat -c '%d:%i' -- "$lock") || invalid

# Open the existing inode read-only. Let flock acquire on this open file
# description via FD 9, then exec the workload with that descriptor still open.
# There is no waiting wrapper whose death could release the workload's lock.
{
  [ "$(stat -Lc '%d:%i' /proc/$$/fd/9)" = "$inode" ] || invalid
  status=0
  flock "$mode" --nonblock --conflict-exit-code 75 9 || status=$?
  case "$status" in
    0) ;;
    75) echo "Maintenance lock is busy" >&2; exit 75 ;;
    *) invalid ;;
  esac
  [ "$(stat -c '%d:%i' -- "$lock")" = "$inode" ] || invalid
  exec "$@"
} 9< "$lock" || invalid
