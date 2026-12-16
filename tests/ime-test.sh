#!/usr/bin/env bash
# Usage: ime-test.sh IMAGE
# Starts IMAGE with an empty config and runs tests/ime in Chromium against its
# web page, checking that typed keys and input method text reach the desktop.
set -euo pipefail

image=$1
here=$(cd "$(dirname "$0")" && pwd)
name=qq-ime-$$
port=${QQ_IME_TEST_PORT:-15800}
config=$(mktemp -d)

cleanup() {
    docker rm -f "$name" >/dev/null 2>&1 || true
    docker run --rm -v "$config:/c" --entrypoint find "$image" /c -mindepth 1 -delete >/dev/null 2>&1 || true
    rmdir "$config" 2>/dev/null || true
}
trap cleanup EXIT

docker run -d --name "$name" -e USER_ID=1000 -e GROUP_ID=1000 \
    -p "127.0.0.1:$port:5800" -v "$config:/config" \
    --shm-size 1g --security-opt seccomp=unconfined \
    "$image" >/dev/null

for _ in $(seq 60); do
    docker exec "$name" curl -fsk -o /dev/null https://127.0.0.1:5800/ 2>/dev/null && break
    sleep 2
done

# The test freezes QQ so it cannot take the keyboard from xev, which only
# works once QQ is up and showing its window.
for _ in $(seq 60); do
    docker exec -u 1000 -e DISPLAY=:0 "$name" xdotool search --class QQ >/dev/null 2>&1 && break
    sleep 2
done
sleep 5

cd "$here/.."
QQ_CONTAINER=$name QQ_WEB_URL=https://127.0.0.1:$port \
    bun --bun x playwright test -c tests/ime/playwright.config.ts
