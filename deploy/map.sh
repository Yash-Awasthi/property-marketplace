#!/usr/bin/env bash
# Gets the newest map of India and puts it in the place of the one in use. The last one stays beside it.
# To go back: mv /srv/map/india.previous.pmtiles /srv/map/india.pmtiles
set -euo pipefail

folder=${MAP_FOLDER:-/srv/map}
source=https://build.protomaps.com
new=$folder/india.part

for days in 1 2 3 4 5 6 7; do
  day=$(date -u -d "$days days ago" +%Y%m%d)
  if curl -fsI --max-time 30 "$source/$day.pmtiles" >/dev/null; then break; fi
  day=
done
[ -n "$day" ] || { echo "No map of the last seven days" >&2; exit 1; }

rm -f "$new"
pmtiles extract "$source/$day.pmtiles" "$new" --bbox=68.0,6.5,97.5,37.1 --maxzoom=15
pmtiles verify "$new"

# The map grows a little each month. One that is much smaller has lost something.
if [ -f "$folder/india.pmtiles" ]; then
  old_size=$(stat -c %s "$folder/india.pmtiles")
  new_size=$(stat -c %s "$new")
  if [ $((new_size * 10)) -lt $((old_size * 9)) ]; then
    echo "The new map has $new_size bytes and the old one $old_size, so the old one stays" >&2
    exit 1
  fi
  ln -f "$folder/india.pmtiles" "$folder/india.previous.pmtiles"
fi
mv "$new" "$folder/india.pmtiles"
echo "The map is now that of $day"
