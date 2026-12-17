#!/bin/bash
set -e
pnpm install --frozen-lockfile
# No database reset, replacement, or forced schema push during a code merge.
# Reconcile only the imported application schema through the normal DB workflow.
pnpm --filter @workspace/db run push
