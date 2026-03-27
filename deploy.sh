#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")"
INSTALL_DIR=$(pwd)
TARGET_DIR="/usr/local/bbb-ai-participant/bbb-bot"

for var in "$@"
do
  if [[ $var == --reset ]] ; then
    echo "Performing a full reset..."
    sudo rm -rf node_modules
  fi
done

if [ ! -d ./node_modules ] ; then
  npm ci --no-progress
fi

npm run build

sudo mkdir -p "$TARGET_DIR"
sudo chown -R bigbluebutton:bigbluebutton "$TARGET_DIR"
sudo rm -rf "$TARGET_DIR"/*
sudo cp -rf dist "$TARGET_DIR"/
sudo cp package.json "$TARGET_DIR"/
sudo cp package-lock.json "$TARGET_DIR"/
sudo chown -R bigbluebutton:bigbluebutton "$TARGET_DIR"

cd "$INSTALL_DIR"

echo ''
echo ''
echo '----------------'
echo 'bbb-bot updated'
