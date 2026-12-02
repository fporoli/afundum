#!/usr/bin/env bash
# Prints the product's slug and name from packages/shared/src/product.ts as KEY=value lines, for the workflows'
# $GITHUB_ENV (`bash scripts/product.sh >> "$GITHUB_ENV"`): the deploys name the instances' containers, folders and
# backups `<slug>-<env>` (apensum-prod, afundum-demo) and their mails by the name. Plain shell on purpose: the
# runners' and servers' node may be too old to read a .ts file. docs/dev/PRODUCT.md.
set -euo pipefail
file="$(dirname "$0")/../packages/shared/src/product.ts"
value() { sed -n "s/^  $1: '\([^']*\)',.*$/\1/p" "$file" | head -n1; }
slug="$(value slug)"
name="$(value name)"
[[ "$slug" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "product.sh: no slug in $file" >&2; exit 1; }
[ -n "$name" ] || { echo "product.sh: no name in $file" >&2; exit 1; }
echo "PRODUCT_SLUG=$slug"
echo "PRODUCT_NAME=$name"
