#!/bin/sh
set -eu

command=${1:-}
[ -n "$command" ] || { echo "Explicit command and --file FILE required" >&2; exit 2; }
shift
found=0
previous=
for arg do
  [ "$arg" != "--hosted" ] || { echo "Hosted mode is unavailable in this package" >&2; exit 2; }
  if [ "$previous" = "--file" ]; then
    case "$arg" in ""|-*) ;; *) found=1 ;; esac
  fi
  previous=$arg
done
[ "$found" = 1 ] || { echo "Explicit --file FILE required" >&2; exit 2; }
if [ "$command" = migrate ]; then
  exec node --import tsx scripts/db/migrate.ts "$@"
fi
exec node --import tsx worker/index.mjs "$command" "$@"
