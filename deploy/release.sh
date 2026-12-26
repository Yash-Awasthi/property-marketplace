#!/usr/bin/env bash
# Release, and the way back, one server after the other.
#
#   deploy/release.sh pack                       in a clean checkout: every check, then release-<id>.tar.gz
#   deploy/release.sh release-<id>.tar.gz        releases it
#   deploy/roll-back.sh                          back to the release before
#
# SERVERS="root@10.0.1.11 root@10.0.1.12"  the first one builds, migrates and runs the backup.
# ALLOW_CHANGE="021_name.sql"              lets a migration through that does not only add.
set -euo pipefail

LIVE=/srv/marketplace
RELEASES=/srv/releases
STATIC=/srv/static
DRAIN=/srv/drain/drain
SERVICES="marketplace-api@4320 marketplace-api@4321 marketplace-worker marketplace-media marketplace-web"

say() { echo "== $*"; }
stop() {
  echo "STOP: $*" >&2
  exit 1
}

# Both go into commands and folder names on the servers.
good_id() {
  local LC_ALL=C
  [[ $1 =~ ^[0-9a-f]{12}$ ]] || stop "not the id of a release: $1"
}
good_names() {
  local name LC_ALL=C
  for name in $1; do
    [[ $name =~ ^[0-9]{3}_[a-z0-9_]+\.sql$ ]] || stop "not the name of a migration in ALLOW_CHANGE: $name"
  done
}

# ---- On your own computer ----

pack() {
  [[ -z $(git status --porcelain) ]] || stop "the checkout has changes that are not committed"
  local id
  id=$(git rev-parse --short=12 HEAD)
  pnpm install --frozen-lockfile
  pnpm check || stop "the checks failed, nothing was packed"
  git archive --format=tar.gz --add-virtual-file=BUILD_ID:"$id" --add-virtual-file=TESTS_PASSED:"$id" \
    -o "release-$id.tar.gz" HEAD
  say "release-$id.tar.gz"
}

# Runs one step of this script on a server.
on() {
  local server=$1
  shift
  ssh "$server" bash /root/release.sh step "$@"
}

send_script() {
  [[ -n ${SERVERS:-} ]] || stop 'set SERVERS, for example SERVERS="root@10.0.1.11 root@10.0.1.12"'
  local server
  for server in $SERVERS; do
    scp -q "${BASH_SOURCE[0]}" "$server:/root/release.sh"
  done
}

release() {
  local package=$1 id first server
  id=$(tar -xzOf "$package" BUILD_ID) || stop "$package has no BUILD_ID"
  good_id "$id"
  good_names "${ALLOW_CHANGE:-}"
  [[ $(tar -xzOf "$package" TESTS_PASSED) == "$id" ]] || stop "$package was not packed after passing checks"
  send_script
  first=${SERVERS%% *}

  for server in $SERVERS; do
    say "$server: is it ready?"
    on "$server" ready
  done
  on "$first" backup
  say "$first: build $id"
  scp -q "$package" "$first:/root/release-$id.tar.gz"
  on "$first" build "$id"
  on "$first" changes "$id" "${ALLOW_CHANGE:-}"
  # Every server gets the very same build, or their pages would ask each other for files nobody has.
  for server in $SERVERS; do
    [[ $server == "$first" ]] || on "$first" give "$id" | on "$server" take "$id"
  done
  for server in $SERVERS; do
    on "$server" publish "$id"
  done
  say "$first: migrate"
  on "$first" migrate "$id"
  for server in $SERVERS; do
    say "$server: switch"
    on "$server" switch "$id" || stop "$server failed and stays out of turn. Read journalctl there, then run roll-back.sh"
  done
  say "released $id"
}

back() {
  send_script
  local server
  for server in $SERVERS; do
    say "$server: back"
    on "$server" back || stop "$server did not come back and stays out of turn. Read journalctl there"
  done
}

# ---- On a server ----

running() { cat "$LIVE/BUILD_ID"; }

# Where the files of a release are on this server.
folder() {
  if [[ $(running) == "$1" ]]; then echo "$LIVE"; else echo "$RELEASES/$1"; fi
}

ready() {
  local free service
  [[ ! -e $DRAIN ]] || stop "this server is out of turn. Run roll-back.sh or see why first"
  free=$(df --output=avail -k /srv | tail -1)
  ((free > 5 * 1024 * 1024)) || stop "less than 5 GB free on /srv (old folders in $RELEASES can go)"
  for service in $SERVICES caddy pgbouncer; do
    systemctl is-active -q "$service" || stop "$service is not running"
  done
}

backup() {
  local url fresh
  url=$(sed -n 's/^OWNER_DATABASE_URL=//p' /etc/marketplace/owner.env)
  fresh=$(psql "$url" -Atc "select coalesce(bool_or(ran_at > now() - interval '1 day'), false) from system_run where name = 'backup'")
  [[ $fresh == t ]] || stop "no good backup in the last day. Run: systemctl start marketplace-backup"
}

build() {
  local id=$1 new=$RELEASES/$1
  [[ $(running) != "$id" ]] || return 0
  rm -rf "$new"
  mkdir -p "$new"
  tar -xzf "/root/release-$id.tar.gz" -C "$new"
  cd "$new"
  pnpm install --frozen-lockfile
  set -a
  . /etc/marketplace/web.env
  set +a
  API_URL=http://127.0.0.1:4300 BUILD_ID="$id" pnpm --filter web build
  chown -R marketplace: apps/web/dist
  rm "/root/release-$id.tar.gz"
}

# Prints the statements of a SQL file that take away or change what the running program uses.
takes_away() {
  # Comments go first, also those inside each other. Texts in quotes stay as they are.
  perl -0777 -pe 's{(\x27(?:[^\x27]|\x27\x27)*\x27)|--[^\n]*|(/\*(?:[^*/]++|\*(?!/)|/(?!\*)|(?2))*\*/)}{$1 // " "}ge' "$1" |
    tr '\n\t\r' '   ' | tr '[:upper:]' '[:lower:]' |
    sed -E 's/, *add /; alter table x add /g; s/is not null//g' | tr ';' '\n' |
    awk '/(^| )(drop|rename) / || /(^| )delete from / || /^ *(truncate|update|create or replace|do [$]) ?/ ||
         /set not null/ || /^ *alter table .* alter (column )?[^ ]+ (set data )?type / ||
         /^ *alter table .* add (constraint|unique|check|primary key|foreign key|exclude)/ ||
         /^ *create unique index/ || /^ *create (constraint )?trigger / || /disable row level security/ || /^ *alter policy / || /^ *revoke / { print; next }
         /^ *alter table .* add .*not null/ && !/default/ { print }'
}

only_adds() {
  local file found bad=0
  for file in "$@"; do
    found=$(takes_away "$file")
    [[ -z $found ]] || {
      echo "$file does not only add:" >&2
      echo "$found" >&2
      bad=1
    }
  done
  return "$bad"
}

changes() {
  local new file name allowed="${*:2}"
  new=$(folder "$1")
  for file in "$new"/database/*.sql; do
    name=$(basename "$file")
    [[ ! -e $LIVE/database/$name ]] || continue
    if [[ " $allowed " == *" $name "* ]]; then
      say "$name: allowed by hand"
    else
      only_adds "$file" || stop "$name. If it is safe, set ALLOW_CHANGE=\"$name\""
    fi
  done
}

give() { tar -C "$(folder "$1")" -cf - .; }

take() {
  if [[ $(running) == "$1" ]]; then
    cat >/dev/null
    return
  fi
  rm -rf "${RELEASES:?}/$1"
  mkdir -p "$RELEASES/$1"
  tar -C "$RELEASES/$1" -xf -
}

# Puts the new build's page files beside the old ones, before any server shows a new page.
publish() {
  mkdir -p "$STATIC"
  # The running build too, so that the clearing below never takes a file that is still in use.
  cp -r "$LIVE/apps/web/dist/client/_astro/." "$STATIC/"
  cp -r "$(folder "$1")/apps/web/dist/client/_astro/." "$STATIC/"
  find "$STATIC" -type f -mtime +30 -delete
  echo "$1" >"$RELEASES/newest"
}

migrate() {
  local secret=/etc/credstore.encrypted/marketplace.secrets extra=()
  [[ ! -e $secret ]] || extra=(-p "LoadCredentialEncrypted=marketplace.secrets:$secret")
  systemd-run --wait --pipe --collect --quiet --uid=marketplace-backup --gid=marketplace --working-directory="$(folder "$1")/apps/server" \
    -p EnvironmentFile=/etc/marketplace/site.env -p EnvironmentFile=/etc/marketplace/owner.env "${extra[@]}" \
    /usr/bin/node src/manage.ts migrate
}

short_test() {
  local url service
  sleep 10
  for url in http://127.0.0.1:4320/health/ready http://127.0.0.1:4321/health/ready \
    http://127.0.0.1:4300/v1/home http://127.0.0.1:4311/en; do
    curl -fsS -o /dev/null --retry 15 --retry-delay 2 --retry-connrefused --max-time 10 "$url" ||
      stop "no good answer from $url"
  done
  for service in $SERVICES; do
    systemctl is-active -q "$service" || stop "$service is not running"
    [[ $(systemctl show -p NRestarts --value "$service") == 0 ]] || stop "$service keeps starting again"
  done
}

# Back into turn, and time for the edges to see it before the next server leaves.
in_turn() {
  rm -f "$DRAIN"
  sleep 10
}

# Takes the server out of turn, swaps the folders, tries it, and takes it back.
swap_to() {
  local new=$1 old
  old=$(running)
  good_id "$new"
  good_id "$old"
  [[ -d $RELEASES/$new ]] || stop "$RELEASES/$new is not there"
  mkdir -p "$(dirname "$DRAIN")"
  touch "$DRAIN"
  sleep 15
  systemctl stop $SERVICES
  rm -rf "${RELEASES:?}/${old:?}"
  mv "$LIVE" "$RELEASES/$old"
  mv "$RELEASES/$new" "$LIVE"
  echo "$old" >"$RELEASES/before"
  systemctl start $SERVICES
  short_test
  in_turn
}

switch() {
  if [[ $(running) == "$1" ]]; then
    say "already runs $1"
  else
    swap_to "$1"
  fi
}

go_back() {
  if [[ $(running) == "$(cat "$RELEASES/newest")" ]]; then
    swap_to "$(cat "$RELEASES/before")"
  elif [[ -e $DRAIN ]]; then
    # It was taken out of turn but never switched.
    systemctl restart $SERVICES
    short_test
    in_turn
  else
    say "does not run the newest release, nothing to do"
  fi
}

step() {
  local name=$1
  shift
  case $name in
    ready | backup) "$name" ;;
    build | changes | give | take | publish | migrate | switch)
      good_id "${1:-}"
      "$name" "$@"
      ;;
    back) go_back ;;
    *) stop "no step called $name" ;;
  esac
}

case ${1:-} in
  pack) pack ;;
  back) back ;;
  step) step "${@:2}" ;;
  only-adds) only_adds "${@:2}" ;;
  *.tar.gz) release "$1" ;;
  *) stop "use: release.sh pack | release.sh release-<id>.tar.gz | roll-back.sh" ;;
esac
