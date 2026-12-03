#!/usr/bin/env bash
# Initializes or upgrades the account tables in place. Safe to re-run.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT_DIR/scripts/db_exec.sh" psql --single-transaction -f - < "$ROOT_DIR/scripts/profile_schema.sql"
