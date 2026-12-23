#!/usr/bin/env python3
"""Hold Ichor's HTML to Markdown against markdownify, which webstead uses.

    python tools/compare_markdown.py [--pages FOLDER]

FOLDER has .html files to try as well. It needs a Python with webstead's dependencies.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from bs4 import BeautifulSoup
from markdownify import markdownify

ROOT = Path(__file__).resolve().parent.parent
CASES = [
    "<p>Hello <b>big</b> <i>world</i></p><p>Two</p>", "plain", "", "a <b> spaced </b>b", "<b></b>x", "<p>a_b *c*</p>", "<h1>One</h1><h2>Two é</h2><h3>Three</h3><h6>6</h6><p>x</p>",
    '<a href="https://a.example/">https://a.example/</a> <a href="/x" title="A &quot;t&quot;">x</a> <a>none</a> <a href="/y"> padded </a>', "line<br>two<br>three",
    "<ul><li>a</li><li>b<ul><li>c<ul><li>d</li></ul></li></ul></li></ul><p>after</p>", '<ol start="3"><li>x</li><li><p>y</p><p>z</p></li></ol>', "<ol><li>a<ul><li>b</li></ul></li></ol>",
    "<blockquote><p>q</p><p>r</p></blockquote>after", "<pre><code>if x:\n    y_z\n</code></pre>", "<pre>\n\n  a\n  b  \n\n</pre>x", "use <code>a_b</code> and <code>x`y</code>",
    '<img src="/a.png" alt="A cat"><img src="/b.png" title="t">', '<h2>With <img src="/a.png" alt="alt"> pic<br>x</h2>', "<div>one</div><div>two</div>", "<div>  <p> x </p>  </div>",
    "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>", "<table><thead><tr><td>A</td></tr></thead><tbody><tr><td>1</td></tr><tr><td>2</td></tr></tbody></table>",
    "<table><tbody><tr><td>1</td><td colspan=2>2</td></tr></tbody></table>", "<table><caption>C</caption><tr><td><p>1</p></td></tr></table>", "<dl><dt>T</dt><dd>D<br>E</dd><dt>U</dt><dd></dd></dl>",
    "<p>a</p>\n\n<p>b</p>\n", "x\n\n  y   z", "a&nbsp;b &amp; &lt;c&gt;", "<del>x</del> <s>y</s> H<sub>2</sub>O <q>said</q>", "<script>x()</script><style>p{}</style>ok<!-- no -->", "<hr>a<hr>",
    '<video src="/v.mp4" poster="/p.png">V</video><video><source src="/w.mp4">W</video>', "<figure><img src=x><figcaption>Cap</figcaption></figure>", "<p>one<b>two</b>\nthree</p>",
    '<p>Hi <a href="https://x.example/@me" class="u-url mention">@<span>me</span></a> <span>yo</span></p>', "<section><h2>S</h2>text<p>p</p>tail</section>", "<ul>\n  <li>a</li>\n  <li></li>\n  <li><b>b</b> c</li>\n</ul>",
    "<p>a <em>b <strong>c</strong></em></p>", "<h1></h1><p></p>x", "<ul><li><pre>code\n\nmore</pre></li></ul>",
]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pages", type=Path)
    a = parser.parse_args()
    cases = list(CASES)
    for page in sorted(a.pages.glob("*.html")) if a.pages else []:
        # Written again first, so that only the conversion is compared and not how broken HTML is read.
        soup = BeautifulSoup(page.read_text(), "html5lib")
        found = soup.select_one(".e-content, article, main")
        if found:
            cases.append(str(found))
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["blood", "build", "html_run.main", "-o", f"{tmp}/run"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        Path(tmp, "in.json").write_text(json.dumps(cases))
        subprocess.run([f"{tmp}/run", f"{tmp}/in.json", f"{tmp}/out.json", "markdown"], check=True)
        results = json.loads(Path(tmp, "out.json").read_text())
    same = 0
    for case, got in zip(cases, results, strict=True):
        want = markdownify(case)
        if got == want:
            same += 1
            continue
        at = next((i for i, (p, q) in enumerate(zip(want, got)) if p != q), min(len(want), len(got)))
        print(f"--- {case[:120]!r}\n  at {at}: markdownify {want[max(0, at - 40):at + 60]!r}\n  ichor {got[max(0, at - 40):at + 60]!r}")
    print(f"{same} of {len(cases)} are the same")
    return same != len(cases)


if __name__ == "__main__":
    sys.exit(main())
