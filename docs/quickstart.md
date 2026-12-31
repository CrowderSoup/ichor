# Quickstart: Ichor on your own computer

At the end you have an Ichor site running at `http://localhost:8787`, which only you can see. You need no account and it costs nothing.

## Before you start

You need a computer with macOS (Apple silicon) or Linux. On Windows, install [WSL](https://learn.microsoft.com/windows/wsl/install)
with Ubuntu, and do everything here in the Ubuntu window.

Commands go in a terminal: Terminal on a Mac, Ubuntu on Windows.

## The quick way

Paste this and press Enter:

```sh
curl -fsSL https://raw.githubusercontent.com/CrowderSoup/ichor/main/install.sh | sh
```

It says what it will install, and waits for your yes. It may ask for your computer's password. On a Mac the tools take about 2 GB of disk. Then it puts Ichor in a folder called `ichor`,
and asks where you want your site:

1. **On this computer.** It asks for your time zone, shows a key to keep, starts the site, and opens it in your browser. There you make a passkey, which signs you in with your face, your finger or your computer's PIN.
2. **Online.** It goes on with your Cloudflare account. [Put Ichor online](deploy.md) says what you need for that.

**Check:** with 1, [http://localhost:8787/admin/](http://localhost:8787/admin/) shows a page called Today once you are signed in, with the passkey or with the key.

`Ctrl+C` stops the site. To start it again, or to put it online later, open a terminal and go to the folder first:

```sh
cd ichor
npm run dev      # starts the site on this computer
npm run setup    # asks again where you want your site
```

If it stops with an error, fix what it says and paste the command again: it keeps what is there. You can [read the script](../install.sh) before you run it. It compares every program it downloads with a checksum, and stops if one differs.

That's all. The rest of this page does the same by hand, and has [help](#if-something-goes-wrong) for both ways.

## By hand

Paste one block at a time, press Enter, and wait until it is done.

### 1. Install the tools

Ichor needs four tools: Git, Node 24 or newer, a C compiler called Clang (16 or newer) with its linker, and Blood, the language Ichor is written in.

**On a Mac**, with [Homebrew](https://brew.sh) installed:

```sh
xcode-select --install
brew install git node lld
```

If the first line says the tools are already installed, that is fine.

**On Ubuntu, Debian or WSL:**

```sh
sudo apt update
sudo apt install -y git curl clang lld
```

Then Node, from [NodeSource](https://github.com/nodesource/distributions), since the one that Ubuntu has is too old. The second line has to say `OK`:

```sh
curl -fsSLO https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key
echo "b42e0321dabdc24e892115da705cf061167eac12a317f23d329862d0aa0a271d  nodesource-repo.gpg.key" | sha256sum -c
sudo install -m 644 nodesource-repo.gpg.key /usr/share/keyrings/nodesource.asc
echo "deb [signed-by=/usr/share/keyrings/nodesource.asc] https://deb.nodesource.com/node_24.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
sudo apt update
sudo apt install -y nodejs
```

**On both**, install Blood:

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/v0.0.29/tools/install/install.sh
sh install.sh --version 0.0.29
```

Then tell your terminal where Blood is, each time it opens:

```sh
echo 'export PATH="$HOME/.blood/bin:$PATH"' >> ~/.zshrc     # on a Mac
echo 'export PATH="$HOME/.blood/bin:$PATH"' >> ~/.bashrc    # on Ubuntu, Debian or WSL
```

Run only the line for your computer. Then close the terminal and open a new one.

**Check:** each of these should show a version and no error.

```sh
git --version
node --version        # v24 or higher
clang --version       # 16 or higher
wasm-ld --version
blood --version       # 0.0.29
```

### 2. Get Ichor

```sh
git clone https://github.com/CrowderSoup/ichor.git
cd ichor
npm install
```

**Check:** it says `added` and a number of packages. Warnings about install scripts are fine.

Every command from here on is run in this `ichor` folder. In a new terminal, go back to it with `cd ichor`.

### 3. Make a site

Choose one:

- **An example site**, with posts to look at:

  ```sh
  npm run dev:db
  ```

  The key to sign in with is `local-owner-key`.

- **An empty site**, like the one you will have online:

  ```sh
  npx cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local
  npm run owner-key
  ```

  If the first asks whether to continue, type `y`. The second shows the owner's key once. Copy it: you sign in with it.
  The site is on UTC until you run `npm run time-zone America/Denver` with [your own zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones).

**Check:** a list of files ending in `.sql`, each with ✅.

If you'd rather sign in with your face, your finger or your computer's PIN, run `npm run passkey`. It shows a link to open once the site runs, within 15 minutes.

### 4. Run it

```sh
npm run dev
```

The first time takes a minute or so, because Ichor is compiled first. Leave this terminal open: the site runs for as long as it does. `Ctrl+C` stops it.

**Check:** [http://localhost:8787](http://localhost:8787) shows a site, and [http://localhost:8787/admin/](http://localhost:8787/admin/) asks for the
owner's key. With the key you come to a page called Today.

## Start over

Stop the site, delete the local database and uploads, and go back to step 3:

```sh
rm -r .cloudflare/state
```

This only touches the site on your computer, never one that is online.

## If something goes wrong

| What you see | What to do |
|---|---|
| `curl: command not found` | On Ubuntu, Debian or WSL: `sudo apt update && sudo apt install -y curl`. |
| `Clang 16 or newer is needed` | Your Ubuntu or Debian is too old for Ichor's tools. Use Ubuntu 24.04, Debian 13, or newer. |
| `Blood isn't installed`, `couldn't run blood` or `blood: command not found` | The terminal can't find Blood. Run the `echo` line for your computer from step 1, and open a new terminal. |
| `missing or invalid package provenance receipt` | Run `blood pkg fetch`, then the command you wanted again. |
| `exceeds its package.blood edge` | This Blood is too old to follow the version Ichor asks for. Install Blood as in step 1. |
| `clang` or `wasm-ld` isn't found | Do step 1 again. On a Mac, `wasm-ld` comes with `brew install lld`. |
| `cf: not found` | `npm install` didn't finish. Run it again. |
| `Something is running on localhost:8787` | Stop `npm run dev` with `Ctrl+C` first. |
| `This site has no owner key yet` | Stop the site, run `npm run owner-key`, and start it again. |
| `This link is over` | Stop the site, run `npm run passkey`, start it again, and open the new link within 15 minutes. |
| `This browser can't use passkeys here.` | Open the site at `http://localhost:8787`, not at a number such as `127.0.0.1`. Otherwise sign in with your key. |
| `That isn't the key.` | Make a new one with `npm run owner-key`. The old one stops working. |

## Next

[Put it online](deploy.md), or look around first with [Your first hour](first-hour.md).
