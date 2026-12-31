#!/usr/bin/env python3
"""Check many requests at once. They share one instance of the module, so each has to get its own answer, the same as alone.

    npm run dev:pretend       (in another terminal, after npm run dev:db)
    python3 dev/check_together.py [http://localhost:8787]
"""
from concurrent.futures import ThreadPoolExecutor

from checks import check, db, done, http_

SAME = {"Sec-Fetch-Site": "same-origin"}
cookie = http_("/admin/login/", {"key": "local-owner-key", "next": "/admin/"}, SAME)[2]["Set-Cookie"].split(";")[0]
owner = {**SAME, "Cookie": cookie}

posts = [f"/blog/post/{slug}/" for slug, in db.execute("SELECT slug FROM posts WHERE deleted = 0 AND published_on IS NOT NULL ORDER BY id LIMIT 12")]
pages = [(p, None) for p in ["/", "/blog/", "/stream/", "/sitemap.xml", "/llms.txt", "/healthz", "/nothing-here/", "/static/site_admin/js/admin.js", *posts]]
pages += [(p, owner) for p in ["/admin/posts/", "/admin/pages/", "/admin/site/menus/"]]


def read(page):
    path, headers = page
    status, body, _ = http_(path, headers=headers or {})
    return status, body


# Twice, because the first look at a page can still change what is kept.
for page in pages:
    read(page)
alone = [read(page) for page in pages]
check("the pages are there", all(status in (200, 302, 404) for status, _ in alone), [(p[0], s) for p, (s, _) in zip(pages, alone)])
with ThreadPoolExecutor(24) as pool:
    for turn in range(6):
        for page, one, other in zip(pages, alone, pool.map(read, pages)):
            check(f"{page[0]} is the same among others", one == other, (one[0], other[0], other[1][:600]))

    # Some write meanwhile: each says what was sent with it, and nobody else's.
    def write(n):
        return n, http_("/micropub", {"h": "entry", "content": f"number {n}"}, {}), read(pages[n % len(pages)]), n % len(pages)

    for n, refused, page, which in pool.map(write, range(60)):
        check("nobody writes without a token", refused[0] == 401, refused[:2])
        check(f"{pages[which][0]} is the same while others write", page == alone[which], page[0])
done()
