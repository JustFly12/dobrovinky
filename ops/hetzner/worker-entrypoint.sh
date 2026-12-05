#!/bin/sh
set -eu

command=${1:-}
[ -n "$command" ] || { echo "Explicit command and --file FILE required" >&2; exit 2; }
shift
admission=unfenced
case "$command" in
  backup-verify)
    export TSX_DISABLE_CACHE=1
    exec node --import tsx worker/index.mjs backup-verify "$@"
    ;;
  sqlite-snapshot|backup-cutoff|backup-generation)
    admission=exclusive
    ;;
  ingestion-status|ingestion-activity|read-broker|sqlite-wal-anchor)
    ;;
  *)
    if [ "${DOBROVINKY_MAINTENANCE_DB+x}${DOBROVINKY_MAINTENANCE_LOCK+x}" != "" ]; then
      case "$command" in
        migrate|ingestion-seed|ingestion-tick|news-tick|release-tick|jokes-seed|jokes-import|withdraw)
          admission=shared ;;
        *)
          echo "Unknown command for the local maintenance gate" >&2
          exit 78 ;;
      esac
    fi
    ;;
esac

configured_file() {
  if [ "${1:-}" != --file ] || [ -z "${2:-}" ]; then
    echo "The local maintenance gate requires --file FILE first" >&2
    exit 78
  fi
  database=$2
  shift 2
  for option do
    case "$option" in
      --file|--file=*)
        echo "The local maintenance gate accepts exactly one --file FILE" >&2
        exit 78 ;;
    esac
  done
}

if [ "$admission" != unfenced ]; then
  configured_file "$@"
fi

found=0
previous=
for arg do
  case "$arg" in
    --hosted|--hosted=*) echo "Hosted mode is unavailable in this package" >&2; exit 2 ;;
  esac
  if [ "$previous" = "--file" ]; then
    case "$arg" in ""|-*) ;; *) found=1 ;; esac
  fi
  previous=$arg
done
[ "$found" = 1 ] || { echo "Explicit --file FILE required" >&2; exit 2; }

if [ "$command" = migrate ]; then
  set -- node --import tsx scripts/db/migrate.ts "$@"
else
  set -- node --import tsx worker/index.mjs "$command" "$@"
fi

if [ "$admission" != unfenced ]; then
  exec /usr/local/bin/dobrovinky-maintenance "$admission" "$database" -- "$@"
fi
exec "$@"
