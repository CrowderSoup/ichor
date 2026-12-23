#!/usr/bin/env python3
"""Hold Ichor's reading of other sites' pages against webstead's (mf2py).

    python tools/compare_pages_elsewhere.py --webstead ../webstead [--pages FOLDER]

FOLDER has real pages to try as well: pairs of <name>.html and <name>.url. It needs a Python with
webstead's dependencies.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARD = '<a class="p-author h-card" href="/me"><img src="/me.jpg" alt=""> Ann  Lee</a>'
CASES = [
    f'<article class="h-entry"><h1 class="p-name">A &amp; B</h1>{CARD}<div class="e-content"><p>One</p><p>Two <b>three</b></p><img src=x.png alt="a cat"></div><a class="u-url" href="post">x</a></article>',
    '<div class="h-entry">Just a note with <a href="/n">a link</a></div>',
    '<div class="h-entry"><p class="p-name e-content">Same text</p></div>',
    f'<div class="h-entry"><h1 class="p-name">{"long " * 40}</h1><p class="p-summary">s</p></div>',
    f'<div class="h-entry"><div class="e-content">{"many words " * 60}</div></div>',
    '<div class="h-feed"><div class="h-entry"><p class="p-name">Inside a feed</p></div></div><title>Feed</title>',
    '<div class="h-card"><span class="p-name">Only Card</span><a class="u-url" href="https://a.example/">a</a></div>',
    '<a class="h-card" href="//b.example/x">Implied</a>', '<img class="h-card" src="/i.png" alt="Pic Person">',
    '<div class="h-card"><a href="u"><img src="p.jpg" alt="Alt Name"></a></div>',
    '<title>T1</title><meta property="og:title" content="OG &quot;T&quot;"><meta property="og:description" content="D <b>x</b>"><meta property="og:url" content="https://canon.example/a"><meta property="og:site_name" content="Site">',
    '<title> Only a\n title </title><svg><title>icon</title></svg>', '<p>nothing</p>', '', '<meta name="description" content="just this">',
    '<meta property="og:url" content="javascript:alert(1)"><title>x</title>',
    '<div class="hentry"><h2 class="entry-title"><a rel="bookmark" href="/wp/1">Old post</a></h2><span class="author vcard"><a class="url fn n" href="/author/x">Old Author</a></span><div class="entry-content"><p>Classic</p></div></div>',
    '<div class="hentry post"><h2 class="entry-title p-name">Both</h2><div class="entry-content e-content"><p>Text<br>line</p></div><div class="vcard"><span class="fn">V</span></div></div>',
    '<div class="h-entry"><span class="p-author">Plain</span><div class="e-content">x</div></div>',
    '<div class="h-entry"><div class="p-author h-card"><span class="p-name">N</span><a class="u-url" href="javascript:x">j</a></div><p class="e-content">x</p></div>',
    '<div class="h-entry"><div class="p-author h-card"><span class="p-name">N</span><img class="u-photo" src="pic.png" alt="z"></div><p class="e-content">x</p></div>',
    '<ul><li class="h-entry"><p class="p-name">first<li class="h-entry"><p class="p-name">second</ul>',
    '<div class="h-entry"><p class="e-content">a<p>b</div>', '<div class="h-event"><b class="p-name">Meet</b><time class="dt-start" datetime="2026-01-01">x</time><a class="u-url" href="?e=1#f">u</a></div>',
    '<div class="h-entry"><div class="e-content"><pre>  a\n   b</pre> after <script>var x = "<p>";</script><style>p{}</style>end</div></div>',
    '<!-- <div class="h-entry"><p class="p-name">no</p></div> --><div class="h-entry"><p class="p-name">yes</p></div>',
    '<base href="https://base.example/dir/"><div class="h-entry"><a class="u-url p-name" href="../up">Up</a></div>',
    '<div class="h-entry"><span class="p-name"><span class="value">va</span>skip<span class="value">lue</span></span><data class="u-url" value="/d"></data></div>',
    '<div class="h-entry"><div class="p-in-reply-to h-cite"><p class="p-name">Theirs</p></div><p class="e-content">Mine</p></div>',
    '<div class="h-entry"><template><p class="p-name">no</p></template><p class="p-name">caf&eacute; &#8212; &#x1F600; &nbsp;x &unknown;</p></div>',
    '<div class=h-entry><p class=p-name>unquoted</p><a class=u-url href=/q>q</a></div>', '<DIV CLASS="h-entry"><P CLASS="p-name">Upper</P></DIV>',
    '<div class="h-entry"><p class="p-name">a < b and c</p></div>', '<div class="u-photo h-entry p-Bad p- h-"><p class="p-name">odd</p></div>',
    '<div class="h-entry"><p>one</p><p>two</p></div>', '<div class="h-entry"><abbr class="p-name" title="Whole">W</abbr></div>',
    '<article class="h-entry"><header><h1 class="p-name"><a class="u-url u-uid" href="/x">Linked</a></h1></header><section class="e-content"><h2>Head</h2><ul><li>a</li><li>b</li></ul></section></article>',
]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--webstead", required=True, type=Path)
    parser.add_argument("--pages", type=Path)
    a = parser.parse_args()
    sys.path.insert(0, str(a.webstead.resolve()))
    os.environ.setdefault("SECRET_KEY", "x")
    import django
    from django.conf import settings

    settings.configure(STATIC_URL="/static/", INSTALLED_APPS=[])
    django.setup()
    from blog import mf2

    mf2.DEFAULT_AVATAR_URL = "NONE"
    cases = [{"html": x, "url": "https://site.example/blog/post?x=1"} for x in CASES]
    for page in sorted(a.pages.glob("*.html")) if a.pages else []:
        cases.append({"html": page.read_text(), "url": page.with_suffix(".url").read_text().strip()})
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["blood", "build", "html_run.main", "-o", f"{tmp}/run"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        Path(tmp, "in.json").write_text(json.dumps(cases))
        subprocess.run([f"{tmp}/run", f"{tmp}/in.json", f"{tmp}/out.json"], check=True)
        results = json.loads(Path(tmp, "out.json").read_text())
    same = 0
    for case, got in zip(cases, results, strict=True):
        want = mf2.parse_target_from_html(case["html"], case["url"])
        want = {"found": False} if want is None else {
            "found": True, "original_url": want["original_url"], "title": want["title"] or "", "text": want["summary_text"], "excerpt": want["summary_excerpt"],
            "truncated": want["summary_truncated"], **{k: want.get(k) or "" for k in ("author_name", "author_url", "author_photo")}}
        wrong = {k: (v, got[k]) for k, v in want.items() if got[k] != v}
        if not wrong:
            same += 1
            continue
        print("---", case["url"], case["html"][:150].replace("\n", " ") if len(case["html"]) < 1500 else "")
        for k, (x, y) in wrong.items():
            at = next((i for i, (p, q) in enumerate(zip(str(x), str(y))) if p != q), min(len(str(x)), len(str(y))))
            print(f"  {k} at {at}: webstead {str(x)[max(0, at - 30):at + 60]!r}, ichor {str(y)[max(0, at - 30):at + 60]!r}")
    print(f"{same} of {len(cases)} are the same")
    return same != len(cases)


if __name__ == "__main__":
    sys.exit(main())
