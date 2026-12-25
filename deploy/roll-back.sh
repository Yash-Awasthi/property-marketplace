#!/usr/bin/env bash
# Back to the release before, one server after the other. The database is not taken back.
# SERVERS="root@10.0.1.11 root@10.0.1.12" deploy/roll-back.sh
set -euo pipefail
exec bash "$(dirname "$0")/release.sh" back
