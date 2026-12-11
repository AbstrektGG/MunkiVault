#!/usr/bin/env bash
# Makes the release file to upload in the admin console (Downloads, the MunkiVault row), from the
# version in package.json and the committed code at HEAD:
#
#   ./scripts/make-release.sh   ->   dist/munkivault-<version>.tar.gz
#
# Raise "version" in package.json and commit before running it: installs compare that number to
# decide whether to update, and the admin console reads it from the file name.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([0-9][0-9.]*\)".*/\1/p' package.json | head -1)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "package.json has no x.y.z version." >&2; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Commit your changes first: the release is made from what is committed." >&2; exit 1; }
mkdir -p dist
out="dist/munkivault-$version.tar.gz"
git archive --format=tar.gz --prefix="munkivault-$version/" -o "$out" HEAD
echo "Made $out ($(du -h "$out" | cut -f1)) from $(git rev-parse --short HEAD)."
echo "Upload it in the admin console: Downloads, MunkiVault. Installs see it within 6 hours."
