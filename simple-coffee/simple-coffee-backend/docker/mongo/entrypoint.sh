#!/bin/bash
set -euo pipefail

# Generate a private replica-set key once per Mongo deployment, never in the image.
keyfile=/data/configdb/mongo-keyfile
if [ ! -s "$keyfile" ]; then
  umask 077
  openssl rand -base64 756 > "$keyfile"
fi
chown mongodb:mongodb "$keyfile"
chmod 400 "$keyfile"
exec /usr/local/bin/docker-entrypoint.sh "$@"
