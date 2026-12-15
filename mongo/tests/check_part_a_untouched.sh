#!/usr/bin/env bash
# Verifies that Part B did not modify any Part A file.
# The manifest (partA.sha256) is a snapshot of the CORRECTED Part A taken when Part B was merged.
# If you edit Part A on purpose later, regenerate it with the command printed below.
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
if sha256sum -c mongo/tests/partA.sha256 --quiet; then echo "PASS  Part A files are byte-identical to the corrected Part A snapshot"; else
  echo "FAIL  a Part A file changed (expected only if you edited Part A on purpose)."
  echo "      Regenerate: sha256sum docker-compose.yml postgres/initdb/* tests/smoke_test.sql tests/concurrency_test.sh > mongo/tests/partA.sha256"; exit 1; fi
