#!/usr/bin/env bash
# Bump the version everywhere it appears, in one place.
#
# The version lives in js/version.js, but it is also the cache-buster on every
# script and brand asset. Updating them by hand is how 2.1.0 shipped a renamed
# favicon that browsers never fetched: the scripts had ?v=, the favicon did not.
#
#   ./bump-version.sh 2.1.1
set -euo pipefail
NEW="${1:?usage: ./bump-version.sh <version>}"
OLD=$(sed -n "s/^const WEBSPLAT_VERSION = '\(.*\)';/\1/p" js/version.js)
[ -n "$OLD" ] || { echo "could not read the current version"; exit 1; }
echo "$OLD -> $NEW"
sed -i "s/const WEBSPLAT_VERSION = '$OLD';/const WEBSPLAT_VERSION = '$NEW';/" js/version.js
sed -i "s/const WEBSPLAT_RELEASED = '[^']*';/const WEBSPLAT_RELEASED = '$(date +%F)';/" js/version.js
# every ?v= on a local asset, whatever its old value
sed -i -E "s@(=\"(js|brand|css|shaders)/[A-Za-z0-9_./-]+\.(js|svg|css))\?v=[^\"]*\"@\1?v=$NEW\"@g" ./*.html
echo "updated: js/version.js and $(ls ./*.html | wc -l) pages"
grep -o "?v=[0-9.]*" ./*.html | sort -u | head -3
