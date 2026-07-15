#!/bin/sh
set -eu

if [ "${NODE_ENV:-development}" = "production" ]; then
  if [ "${AI_PROVIDER:-}" != "openai" ]; then
    echo "AI_PROVIDER=openai is required in production" >&2
    exit 78
  fi
  if [ -z "${OPENAI_API_KEY:-}" ]; then
    echo "OPENAI_API_KEY is required in production" >&2
    exit 78
  fi
fi

exec "$@"

