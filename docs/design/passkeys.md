# Passkeys, and a code to scan

Proposed on 2026-12-31. Not built yet.

You sign in with your face, your finger or your device's PIN. The first time, you scan a code that the setup shows in the terminal.

## Setting up a site

1. `npm run setup` puts the site online, as today, and waits until its address answers. A new one can take some minutes.
2. It shows a QR code, and the same link as text for who has no phone at hand.
3. The phone opens a page of the site with one button: **Create your passkey**. The phone asks for a face or a finger.
4. The phone is signed in and shows Today. The terminal says that it worked, and ends.

No key to copy, and nothing to keep in a password manager by hand.

On this computer, `npm run setup` opens the link in the browser instead. A phone can't reach a site that is only here.

## Signing in afterwards

- The sign-in page has one button, and browsers also offer the passkey by themselves.
- Phones and password managers usually bring a passkey to your other devices. On one that doesn't have it, the browser shows a code of its own, which your phone scans.
- **Site → Passkeys** lists them, each with a name and when it was last used. You can add one, rename one, and remove one. Removing one also signs out the browsers that came in with it.

## The way back in

`npm run online sign-in` shows a new code. It's for a lost phone, and for a new domain: a passkey only works at the address where it was made, so a site that moves from `workers.dev` to its own domain needs a new one. The setup and the deploy notice such a move and say so.

Who can run that command has your Cloudflare account, and so has the site already. This makes the owner's key unnecessary.

## The link

- It works once, for 15 minutes, and a new one replaces the one before. The database only has its hash.
- Opening it does nothing yet. Only creating the passkey uses it up, so a preview of the link by some app doesn't.
- Its secret is behind the `#`, which browsers don't send along, so it's in no log.

## In the code

- `web.auth` of blood-web checks what the phone answers, and its island commands ask the browser for it. Ichor writes no JavaScript for either.
- Phones sign with P-256. Blood's `crypto.Unaudited`, the only one that runs in a Worker, refuses that kind, but Blood's `tls` package can check it. A small layer adds this one check and passes on everything else. When Blood's own can do it, the layer goes.
- Two tables: passkeys, and what is asked for right now (links and challenges), each good for one use. A session knows its passkey.
- The code in the terminal is drawn by `uqr`, a small package without others behind it.

## What to know

Blood's cryptography isn't audited, and this part of blood-web is new. A mistake there could let someone in. So the checks don't only try what works. They also try a wrong signature, another site's answer, an old challenge, one that was used before, and a passkey that was removed.
