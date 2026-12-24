#!/bin/sh
# Writes down what the Blood that workspace.blood names has to be, for install.sh to check. Run it after changing
# that version, look at what changed, and commit it: sh tools/pin-blood.sh
set -eu
cd "$(dirname "$0")/.."
version=$(grep -o '[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*' workspace.blood | head -n 1)
temp=$(mktemp -d)
trap 'rm -r "$temp"' EXIT
get() { curl -fsSL --proto '=https' --tlsv1.2 -o "$temp/$1" "$2"; }
get sums "https://github.com/anomalyco/blood/releases/download/v$version/SHA256SUMS.txt"
get install.sh "https://github.com/anomalyco/blood/raw/v$version/tools/install/install.sh"
{
	grep -E "^[0-9a-f]{64}  blood-$version-(linux|macos)-[a-z0-9_]+\.tar\.gz$" "$temp/sums"
	printf '%s  blood-%s-install.sh\n' "$( (sha256sum "$temp/install.sh" 2>/dev/null || shasum -a 256 "$temp/install.sh") | cut -d ' ' -f 1)" "$version"
} >"$temp/pins"
[ "$(wc -l <"$temp/pins")" -ge 4 ] || { echo "Blood $version has no builds for some systems." >&2; exit 1; }
cat "$temp/pins" >tools/blood.sha256
cat tools/blood.sha256
