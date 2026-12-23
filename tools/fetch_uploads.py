#!/usr/bin/env python3
"""Download the uploads of an export that was made with --links, from their public addresses.

    python3 tools/fetch_uploads.py export

It can be run again to get what failed.
"""
import hashlib
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

folder = Path(sys.argv[1])
uploads = json.loads((folder / "uploads.json").read_text())
files = json.loads((folder / "files.json").read_text())


def fetch(item):
    key, upload = item
    name = hashlib.sha256(f"media/{key}".encode()).hexdigest()
    target = folder / "files" / name
    if not target.exists():
        if not upload["url"].startswith("https://"):
            return key, None, "not an https address"
        try:
            with urllib.request.urlopen(urllib.request.Request(upload["url"], headers={"User-Agent": "Mozilla/5.0"}), timeout=120) as r:
                body = r.read()
        except OSError as error:
            return key, None, str(error)
        target.write_bytes(body)
    return key, {"file": name, "content_type": upload["content_type"]}, ""


failed = []
with ThreadPoolExecutor(8) as pool:
    for key, entry, error in pool.map(fetch, uploads.items()):
        if entry:
            files[f"media/{key}"] = entry
        else:
            failed.append(f"{key}: {error}")
(folder / "files.json").write_text(json.dumps(files, indent=1))
print(f"{len(uploads) - len(failed)} of {len(uploads)} uploads are here.")
if failed:
    print("Not fetched:\n  " + "\n  ".join(failed))
