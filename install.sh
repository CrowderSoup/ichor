#!/bin/sh
# Installs what Ichor needs, gets Ichor, and starts its setup:
#
#     curl -fsSL https://raw.githubusercontent.com/CrowderSoup/ichor/main/install.sh | sh
#
# It says what it will install and asks first. ICHOR_YES=1 skips that question, ICHOR_DIR is where Ichor goes, and
# without a terminal it stops before the setup. docs/quickstart.md has the same steps by hand.
#
# Nothing it downloads is run before its checksum is compared with the one written down here, or in
# tools/blood.sha256 for Blood. Packages come from apt and Homebrew, which check them too, and from npm by the
# checksums in package-lock.json.
set -eu

# Homebrew's own installer, as it was on 2026-12-24, and the key that signs Node's packages for Ubuntu and Debian.
BREW_COMMIT=6e00322e1cb8d4a9f048a35857771ab8a3f4eb00
BREW_SHA256=1a3e980f037257256f665a6dd3a67091d6f760e62459ea73c1bbd2e454c6530b
NODE_KEY_SHA256=b42e0321dabdc24e892115da705cf061167eac12a317f23d329862d0aa0a271d

say() { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nThat stopped: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
# The first number that a tool gives as its version, or 0.
major() { have "$1" && "$1" --version 2>/dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\).*/\1/p' | head -n 1 | grep . || say 0; }
sha256_of() { if have sha256sum; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }
# Downloads $1 to the file $2, and stops unless its checksum is $3.
fetch() {
	curl -fsSL --proto '=https' --tlsv1.2 -o "$2" "$1" || die "$1 couldn't be downloaded."
	[ -n "$3" ] && [ "$(sha256_of "$2")" = "$3" ] || { rm -f "$2"; die "$1 isn't what Ichor expects, so it wasn't used. It may only be newer: see https://github.com/CrowderSoup/ichor/issues."; }
}
terminal() { (: </dev/tty) 2>/dev/null; }

# Everything is in a function, so that half a download runs nothing.
main() {
	dir=${ICHOR_DIR:-$PWD/ichor}
	PATH="$HOME/.blood/bin:$PATH"
	export PATH
	case "$(uname -s)-$(uname -m)" in
	Darwin-arm64) on=mac; profile="$HOME/.zshrc" ;;
	Darwin-*) die "Ichor's language, Blood, needs a Mac with Apple silicon." ;;
	Linux-*) on=linux; profile="$HOME/.bashrc" ;;
	*) die "this works on a Mac or on Linux. On Windows, install WSL with Ubuntu, and run it there." ;;
	esac
	case "${SHELL:-}" in */zsh) profile="$HOME/.zshrc" ;; esac

	need=""
	# On a Mac, git and clang exist as stand-ins until Apple's tools are installed.
	if [ $on = mac ] && ! xcode-select -p >/dev/null 2>&1; then need="$need apple"; fi
	[ $on = mac ] || have git || need="$need git"
	[ $on = mac ] || [ "$(major clang)" -ge 16 ] || need="$need clang"
	have wasm-ld || need="$need lld"
	[ "$(major node)" -ge 24 ] && have npm || need="$need node"

	say "This sets up Ichor in $dir."
	[ -z "$need" ] || say "First it installs what is missing:$need."
	say "It also gets Blood, the language Ichor is written in, into $HOME/.blood, unless it's there."
	if [ -z "${ICHOR_YES:-}" ] && terminal; then
		printf 'Go on? [Y/n] '
		read -r answer </dev/tty
		case "$answer" in [nN]*) say "Nothing was changed."; exit 0 ;; esac
	fi

	if [ -n "$need" ]; then
		step "Installing$need"
		if [ $on = mac ]; then mac_tools; elif have apt-get; then apt_tools; else
			die "install these yourself, since this isn't Ubuntu or Debian, and run this again:$need. Ichor wants Node 24 and Clang 16, or newer."
		fi
	fi
	[ "$(major node)" -ge 24 ] || die "Node 24 or newer is needed, and this terminal finds $(node --version 2>/dev/null || say none)."
	[ "$(major clang)" -ge 16 ] || die "Clang 16 or newer is needed, and this is $(major clang). Ubuntu 24.04 and Debian 13 have it; older ones don't."
	have wasm-ld || die "wasm-ld is missing. It comes with the package lld."

	step "Getting Ichor"
	if [ -f "$dir/workspace.blood" ]; then
		say "It is in $dir already, and stays as it is."
	elif [ -e "$dir" ]; then
		die "$dir exists and isn't Ichor. Run this in another folder."
	else
		git clone --quiet https://github.com/CrowderSoup/ichor.git "$dir"
	fi
	cd "$dir"

	wanted=$(grep -o '[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*' workspace.blood | head -n 1)
	[ -n "$wanted" ] || die "workspace.blood doesn't say which Blood it needs."
	found=$(blood --version 2>/dev/null | grep -o '[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*' | head -n 1 || :)
	if [ "$(printf '%s\n' "$wanted" "${found:-0.0.0}" | sort -V | tail -n 1)" != "${found:-0.0.0}" ]; then
		step "Installing Blood $wanted"
		case "$(uname -s)-$(uname -m)" in
		Darwin-arm64) build=macos-arm64 ;;
		Linux-x86_64) build=linux-x86_64 ;;
		Linux-aarch64) build=linux-arm64 ;;
		*) die "Blood has no build for $(uname -m)." ;;
		esac
		pin() { sed -n "s/^\([0-9a-f]\{64\}\)  $1\$/\1/p" tools/blood.sha256 2>/dev/null; }
		archive="blood-$wanted-$build.tar.gz"
		[ -n "$(pin "$archive")" ] || die "tools/blood.sha256 has no checksum for $archive. If you changed workspace.blood, run: sh tools/pin-blood.sh"
		temp=$(mktemp -d)
		fetch "https://github.com/anomalyco/blood/raw/v$wanted/tools/install/install.sh" "$temp/install.sh" "$(pin "blood-$wanted-install.sh")"
		fetch "https://github.com/anomalyco/blood/releases/download/v$wanted/$archive" "$temp/$archive" "$(pin "$archive")"
		sh "$temp/install.sh" --version "$wanted" --archive "$temp/$archive" --checksums tools/blood.sha256 >"$temp/log" 2>&1 || { cat "$temp/log" >&2; die "Blood didn't install."; }
		rm -r "$temp"
	fi
	if [ -d "$HOME/.blood/bin" ] && ! grep -qs '\.blood/bin' "$profile"; then
		# shellcheck disable=SC2016
		printf '\n%s\n' 'export PATH="$HOME/.blood/bin:$PATH"' >>"$profile"
		say "New terminals find Blood through a line in $profile."
	fi

	step "Getting Ichor's packages"
	npm ci --no-audit --no-fund --loglevel=error

	if terminal; then
		npm run --silent setup </dev/tty
	else
		say ""
		say "Ichor is ready to be set up. In a terminal: cd $dir && npm run setup"
	fi
}

apt_tools() {
	sudo=""
	[ "$(id -u)" = 0 ] || sudo=sudo
	$sudo apt-get update -qq
	$sudo apt-get install -y -qq git curl ca-certificates clang lld >/dev/null
	case "$need" in *node*)
		# The packages of NodeSource, which https://nodejs.org points to. apt checks each with this key.
		temp=$(mktemp -d)
		fetch https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key "$temp/key" "$NODE_KEY_SHA256"
		printf 'Types: deb\nURIs: https://deb.nodesource.com/node_24.x\nSuites: nodistro\nComponents: main\nArchitectures: %s\nSigned-By: /usr/share/keyrings/nodesource.asc\n' "$(dpkg --print-architecture)" >"$temp/sources"
		printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' >"$temp/preferences"
		# An older setup of the same would be in the way.
		$sudo rm -f /etc/apt/sources.list.d/nodesource.list
		$sudo install -m 644 "$temp/key" /usr/share/keyrings/nodesource.asc
		$sudo install -m 644 "$temp/sources" /etc/apt/sources.list.d/nodesource.sources
		$sudo install -m 644 "$temp/preferences" /etc/apt/preferences.d/nodejs
		rm -r "$temp"
		$sudo apt-get update -qq
		$sudo apt-get install -y -qq nodejs >/dev/null
		;;
	esac
}

mac_tools() {
	if ! have brew && [ -x /opt/homebrew/bin/brew ]; then eval "$(/opt/homebrew/bin/brew shellenv)"; fi
	if ! have brew; then
		terminal || die "Homebrew is needed first: https://brew.sh"
		say "Homebrew comes first. Its own installer asks for your Mac's password, and gets Apple's tools too."
		temp=$(mktemp)
		fetch "https://raw.githubusercontent.com/Homebrew/install/$BREW_COMMIT/install.sh" "$temp" "$BREW_SHA256"
		/bin/bash "$temp" </dev/tty
		rm "$temp"
		eval "$(/opt/homebrew/bin/brew shellenv)"
		# shellcheck disable=SC2016
		grep -qs 'brew shellenv' "$HOME/.zprofile" || printf '\n%s\n' 'eval "$(/opt/homebrew/bin/brew shellenv)"' >>"$HOME/.zprofile"
	fi
	if ! xcode-select -p >/dev/null 2>&1; then
		xcode-select --install || :
		say "A window opened to install Apple's tools. Press Enter here when it's done."
		read -r _ </dev/tty
	fi
	have wasm-ld || brew install --quiet lld
	[ "$(major node)" -ge 24 ] || brew install --quiet node
}

main "$@"
