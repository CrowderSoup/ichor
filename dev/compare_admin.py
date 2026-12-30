#!/usr/bin/env python3
"""Compare the admin of two versions of Ichor, page by page, by what a browser makes of the HTML.

    python3 dev/compare_admin.py OLD NEW [/admin/one/page/ ...]

Both need the same database. Without pages, it goes to all that the old one links to. Attributes can be in another order, and spaces
between elements don't count.
"""
import difflib
import json
import re
import sys
import urllib.parse
import urllib.request
from html.parser import HTMLParser

OLD, NEW, *PAGES = sys.argv[1:]
VOID = "area base br col embed hr img input link meta source track wbr".split()
SAME = {"Sec-Fetch-Site": "same-origin"}


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


opener = urllib.request.build_opener(Stay)


def get(base, path, form=None, cookie=""):
    req = urllib.request.Request(base + path, data=urllib.parse.urlencode(form).encode() if form else None, headers={**SAME, "Cookie": cookie, "User-Agent": "ichor-checks", "X-Ichor-Ahead": "1"})
    try:
        with opener.open(req, timeout=60) as r:
            return r.status, r.read().decode(errors="replace"), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace"), e.headers


class Lines(HTMLParser):
    """A page as one line for each element and text."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.links, self.depth, self.text, self.is_json, self.hidden = [], [], 0, "", False, []

    def flush(self):
        text = re.sub(r"\s+", " ", self.text).strip()
        self.text = ""
        if text and self.is_json:
            # What a script reads is compared as data.
            text = json.dumps(json.loads(text), sort_keys=True).replace(OLD, "").replace(NEW, "")
        if text:
            self.out.append("  " * self.depth + text)

    def handle_starttag(self, tag, attrs):
        self.flush()
        attrs = {k: re.sub(r"\s+", " ", v or "").strip() for k, v in attrs}
        if tag == "input" and attrs.get("name") == "csrfmiddlewaretoken" or tag == "path":
            return
        attrs.pop("data-csrf", None)
        # That is what a button in a form is anyway.
        if tag == "button" and attrs.get("type") == "submit":
            attrs.pop("type")
        # Nothing points at these.
        if tag == "input" and re.fullmatch(r"id_.*\.(id|remove)", attrs.get("id", "")):
            attrs.pop("id")
        self.is_json = tag == "script" and attrs.get("type") == "application/json"
        self.links += [attrs[k] for k in ("href",) if k in attrs and tag == "a"]
        if tag == "form":
            self.hidden = [len(self.out) + 1]
        attrs = {k: re.sub(r"(\?v=|preview=)[0-9a-f:.a-z]+", "", v).replace(OLD, "").replace(NEW, "") for k, v in attrs.items() if v or k not in ("class", "value", "id")}
        line = f"<{tag}" + "".join(f' {k}="{v}"' for k, v in sorted(attrs.items())) + ">"
        # Where a form has its hidden fields is all the same.
        if self.hidden and attrs.get("type") == "hidden" and attrs.get("name", "").startswith("_"):
            at = self.hidden[0]
            self.hidden.append(line)
            self.out[at : at + len(self.hidden) - 2] = sorted(self.hidden[1:])
            return
        self.out.append("  " * self.depth + line)
        if tag not in VOID:
            self.depth += 1

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        self.flush()
        if tag == "form":
            self.hidden = []
        self.is_json = False
        if tag not in VOID and tag != "path":
            self.depth -= 1

    def handle_data(self, data):
        self.text += data


def lines(body):
    p = Lines()
    p.feed(body)
    p.flush()
    return p


owner = {base: get(base, "/admin/login/", {"key": "local-owner-key", "next": "/admin/"})[2]["Set-Cookie"].split(";")[0] for base in (OLD, NEW)}
todo, seen, different = list(PAGES or ["/admin/"]), set(), 0
while todo:
    path = todo.pop(0)
    if path in seen or len(seen) > 400:
        continue
    seen.add(path)
    a, b = (get(base, path, cookie=owner[base]) for base in (OLD, NEW))
    old, new = lines(a[1]), lines(b[1])
    if not PAGES and "text/html" in (a[2]["Content-Type"] or ""):
        for link in old.links:
            url = urllib.parse.urlsplit(urllib.parse.urljoin(path, link))
            to = url.path + (f"?{url.query}" if url.query else "")
            if not url.netloc and url.path.startswith("/admin/") and "logout" not in url.path and to not in seen:
                todo.append(to)
    # Other kinds of answers have to be the same as they are.
    if a[0] == b[0] and (old.out == new.out if "text/html" in (a[2]["Content-Type"] or "") else a[1] == b[1]):
        continue
    different += 1
    print(f"--- {path}: {a[0]} {b[0]}")
    if a[0] == b[0]:
        print("\n".join([x[:230] for x in difflib.unified_diff(old.out, new.out, "old", "new", lineterm="", n=1)][2:60]))
print(f"{len(seen)} pages, {different} different")
