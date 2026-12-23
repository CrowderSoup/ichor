#!/usr/bin/env python3
"""Hold the dtl engine against Django: same templates, same data, same bytes.

  python tools/compare_django.py --webstead DIR [--rounds N] [--seed N]

Run it with a Python that has Django (webstead's .venv does). DIR is a webstead checkout, whose
templates are rendered with random data. Without it only the handwritten cases run.
"""
import argparse
import datetime as real_datetime
import html
import json
import random
import re
import subprocess
import sys
import tempfile
import types
from pathlib import Path
from urllib.parse import quote

import django
import django.urls
from django.conf import settings

ROOT = Path(__file__).resolve().parent.parent
NOW = "2026-12-22T15:04:05+00:00"

lib = types.ModuleType("ichor_tags")
from django import template  # noqa: E402

register = lib.register = template.Library()


@register.simple_tag
def theme_static(path):
    return "/theme/" + path


@register.simple_tag(takes_context=True)
def author_hcard_name(context, user=None):
    cards = user.get("hcards") if isinstance(user, dict) else None
    for card in cards if isinstance(cards, list) else []:
        if isinstance(card, dict) and isinstance(card.get("name"), str) and card["name"]:
            return card["name"]
    own = context.get("site_author_hcard")
    name = own.get("name") if isinstance(own, dict) else None
    return name if isinstance(name, str) else ""


sys.modules["ichor_tags"] = lib
empty = types.ModuleType("ichor_empty")
empty.register = template.Library()
sys.modules["ichor_empty"] = empty

settings.configure(USE_TZ=True, TIME_ZONE="UTC", LANGUAGE_CODE="en-us", STATIC_URL="/static/", INSTALLED_APPS=[])
django.setup()


def reverse(name, args=None, kwargs=None, current_app=None, **_):
    if name == "missing":
        raise django.urls.NoReverseMatch(name)
    out = f"/{name}/"
    out += "".join(quote(str(a)) + "/" for a in args or [])
    return out + "".join(f"{k}:{quote(str(v))}/" for k, v in (kwargs or {}).items())


django.urls.reverse = reverse


class Frozen(real_datetime.datetime):
    @classmethod
    def now(cls, tz=None):
        return real_datetime.datetime.fromisoformat(NOW).astimezone(tz) if tz else real_datetime.datetime.fromisoformat(NOW).replace(tzinfo=None)


import django.template.defaulttags as defaulttags  # noqa: E402
import django.utils.timesince as timesince_module  # noqa: E402

defaulttags.datetime = Frozen
shim = types.ModuleType("datetime")
shim.__dict__.update(real_datetime.__dict__)
shim.datetime = Frozen
type.__setattr__(Frozen, "__instancecheck__", None)


class _Meta(type):
    def __instancecheck__(cls, other):
        return isinstance(other, real_datetime.datetime)


class FrozenAny(real_datetime.datetime, metaclass=_Meta):
    now = Frozen.now

    def __new__(cls, *a, **k):
        return real_datetime.datetime(*a, **k)


shim.datetime = FrozenAny
timesince_module.datetime = shim

from django.template import Context, Engine  # noqa: E402
from django.utils.safestring import mark_safe  # noqa: E402


class Many(list):
    """A list that also answers to what templates ask of a queryset."""

    def all(self):
        return self

    def count(self):
        return len(self)

    def exists(self):
        return bool(self)

    def first(self):
        return self[0] if self else None

    def last(self):
        return self[-1] if self else None


class Thing(dict):
    def __str__(self):
        return str(self["__str__"]) if "__str__" in self else dict.__repr__(self)


def to_python(v):
    if isinstance(v, list):
        return Many(to_python(x) for x in v)
    if isinstance(v, dict):
        if set(v) == {"$date"}:
            s = v["$date"]
            return real_datetime.date.fromisoformat(s) if len(s) == 10 else real_datetime.datetime.fromisoformat(s)
        if set(v) == {"$safe"}:
            return mark_safe(v["$safe"])
        return Thing({k: to_python(x) for k, x in v.items()})
    return v


NAMES = ("static", "i18n", "l10n", "tz", "cache", "author", "theme", "widgets")


def with_django(case):
    layers = {}
    for f in case["templates"]:
        layers.setdefault(f["layer"], {})[f["name"]] = f["source"]
    loaders = [("django.template.loaders.locmem.Loader", layers[k]) for k in sorted(layers)]
    libraries = {n: "ichor_empty" for n in NAMES} | {"static": "django.templatetags.static"}
    engine = Engine(loaders=loaders, libraries=libraries, builtins=["ichor_tags", "django.templatetags.static"])
    try:
        context = Context({k: to_python(v) for k, v in case["context"].items()})
        return True, str(engine.get_template(case["render"]).render(context))
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"


# --- Handwritten cases -----------------------------------------------------------------------

VALUES = {
    "zero": 0, "one": 1, "n": 1234567, "neg": -3, "pi": 3.14159, "half": 2.5, "ten": 10.0, "small": 0.000012, "t": True, "f": False,
    "none": None, "empty": "", "s": "Tom & \"Jerry's\" <b>", "words": "the quick  brown fox's 2nd jump", "uni": "héllo wörld ünïcode ✓ 日本",
    "safe": {"$safe": "<em>a & b</em> it's"}, "lines": "a\nb\n\nc <d>\r\ne", "num": "42", "fnum": "3.7", "l": [3, 1, 2], "el": [], "sl": ["a", "<b>", "c&d"],
    "d": {"a": 1, "b": "x<y"}, "ed": {}, "date": {"$date": "2026-02-03"}, "dt": {"$date": "2025-07-09T00:30:00+00:00"},
    "noon": {"$date": "2024-02-29T12:00:59.123456+00:00"}, "url": "see https://example.com/a?b=c&d=e, (www.x.org/y) or me@example.com. a.com/x! http://é.fr/ü;",
    "html": "<p class='a>b'>one <b>two three</b> four</p><br/><!-- x --><i>five &amp; six</i>", "nested": ["a", ["b", ["c"], "<d>"], "e"],
    "rows": [{"k": 2, "n": "b", "g": "x"}, {"k": 1, "n": "a", "g": "x"}, {"k": 2, "n": "c", "g": "y"}],
}
FILTERS = """addslashes capfirst escape escapejs filesizeformat first force_escape iriencode last length linebreaks linebreaksbr linenumbers lower
make_list safe slugify striptags title upper urlize wordcount date floatformat json_script pluralize time timesince timeuntil urlencode yesno
add:1 add:"x" add:"-5" add:l center:12 cut:"b" cut:" " cut:"" default:"<d>" default:none default_if_none:"<d>" floatformat:2 floatformat:"-2" floatformat:"2g"
floatformat:0 join:", " join:"<" ljust:9 rjust:9 slice:":2" slice:"1:" slice:"-2:" slice:"::2" slice:"::-1" slice:"5:1" slice:"x" slice:"2" truncatechars:5 truncatechars:1 truncatechars:0
truncatechars:"x" truncatewords:2 urlencode:"" urlizetrunc:12 yesno:"a,b" yesno:"a,b,c" yesno:"a" pluralize:"es" pluralize:"y,ies" pluralize:"a,b,c" divisibleby:3 get_digit:1 get_digit:9
date:"D, d M Y H:i:s" date:"N jS, y" date:"c" date:"U" date:"r" date:"W o z t L w" date:"b E F f g G h P A a" date:"e T O Z u I" date:"\\\\Y Y" date:"SHORT_DATE_FORMAT" time:"H:i"
json_script:"my-id" dictsort:"k" dictsortreversed:"k" dictsort:"g" dictsort:"zz" dictsort:0 safeseq|join:"" escapeseq|join:"" lower|title title|cut:"a"|upper
phone2numeric unordered_list stringformat:"s" stringformat:"d" stringformat:"05d" stringformat:".2f" stringformat:"+8.1f" stringformat:"-6s" stringformat:"x" stringformat:".3s" stringformat:"q"
truncatechars_html:4 truncatechars_html:20 truncatewords_html:1 truncatewords_html:2 truncatewords_html:9""".split("\n")

SNIPPETS = r"""
{% for x in l %}{{ forloop.counter }}:{{ x }}{% if not forloop.last %},{% endif %}{% empty %}none{% endfor %}
{% for x in el %}{{ x }}{% empty %}none{% endfor %}{% for x in none %}{% empty %}n{% endfor %}{% for x in missing %}{% empty %}m{% endfor %}
{% for x in l reversed %}{{ x }}{{ forloop.revcounter0 }}{{ forloop.first }}{% endfor %}
{% for a in rows %}{% for b in l %}{{ forloop.parentloop.counter0 }}{{ b }} {% endfor %}{% endfor %}{{ a }}
{% for k, v in d.items %}{{ k }}={{ v }};{% endfor %}{% for k in d %}{{ k }}{% endfor %}{% for c in uni %}{{ c }}.{% endfor %}
{% for x in one %}{% endfor %}
{% for a, b in l %}{{ a }}{% endfor %}
{% for x in l %}{% cycle 'a' 'b' s %}{% cycle 'x' 'y' as z silent %}{{ z }}{% endfor %}{{ z }}
{% cycle 'a' 'b' as q %}{% cycle q %}{% cycle q %}{% resetcycle q %}{% cycle q %}
{% for x in rows %}{% ifchanged x.g %}[{{ x.g }}]{% else %}-{% endifchanged %}{% ifchanged %}{{ x.k }}{% endifchanged %}{% endfor %}
{% for y in l %}{% for x in rows %}{% ifchanged x.g %}[{{ x.g }}]{% endifchanged %}{% endfor %}{% endfor %}
{% regroup rows by g as gs %}{% for g in gs %}{{ g.grouper }}:{% for x in g.list %}{{ x.n }}{% endfor %} {% endfor %}{% for a, b in gs %}{{ a }}{{ b|length }}{% endfor %}
{% regroup rows|dictsort:"k" by k as gs %}{{ gs|length }}{% for g in gs %}{{ g.grouper }}{{ g.list|length }}{% endfor %}
{% regroup missing by g as gs %}[{{ gs }}]
{% with a=s b=l.0 c="<i>" %}{{ a }}{{ b }}{{ c }}{% endwith %}{{ a }}{% with s as q %}{{ q }}{% endwith %}
{% firstof none empty s %}{% firstof none "<x>" %}{% firstof none empty %}{% firstof zero s as v %}{{ v }}
{% now "Y-m-d H:i" %}{% now "Y" as y %}{{ y }}{% if y == "2026" %}ok{% endif %}{% now "DATE_FORMAT" %}
{% widthratio 5 10 100 %}{% widthratio half ten 7 %}{% widthratio 1 0 5 %}{% widthratio s 1 5 %}{% widthratio 5 10 100 as w %}[{{ w }}]
{% url 'post' slug=s %}{% url 'post' s 3 %}{% url 'missing' as u %}[{{ u }}]{% url 'a' as u %}{{ u }}
{% url 'missing' %}
{% static 'a b.css' %}{% theme_static "css/x.css" %}{% static s as q %}{{ q }}{% author_hcard_name %}
{% autoescape off %}{{ s }}{{ sl|join:"<" }}{% endautoescape %}{{ s }}{% filter upper %}a {{ s }}{% endfilter %}{% filter force_escape|lower %}<A>{% endfilter %}
{% spaceless %} <p> <a>x y</a>  </p>
 {{ s }} <b> </b> {% endspaceless %}|
{% templatetag openblock %}{% templatetag closevariable %}{% verbatim %}{{ a }}{% if %}{% endverbatim %}{% verbatim x %}{% endverbatim %}{% endverbatim x %}
{% comment "why" %}{% if %}{{ | }}{% endcomment %}a{# b {{ c }} #}d{{ '{#' }}
{{ s.0 }}{{ l.1 }}{{ l.9 }}{{ d.a }}{{ d.zz }}{{ d.a.b }}{{ rows.0.n }}{{ rows.count }}{{ rows.all.first.n }}{{ dt.year }}{{ date.hour }}{{ none.x }}
{{ True }}{{ False }}{{ None }}{{ 5 }}{{ -5 }}{{ 1.50 }}{{ "a\"b" }}{{ 'it\'s' }}{{ "<b>" }}{{ _("hi") }}{{ "a|b"|upper }}{{ s | lower }}
{{ l }}{{ d }}{{ rows.0 }}{{ sl }}{{ pi }}{{ ten }}{{ small }}{{ date }}{{ dt }}{{ noon }}{{ safe }}{{ el }}{{ ed }}{{ t }}
{{ s|default:missing }}
{% if s|default:missing %}a{% else %}b{% endif %}{% if t and s|default:missing %}a{% else %}b{% endif %}{% if t or s|default:missing %}a{% endif %}{% if not s|default:missing %}a{% else %}b{% endif %}
{% if missing == None %}1{% endif %}{% if missing is None %}2{% endif %}{% if none == empty %}3{% endif %}{% if one == t %}4{% endif %}{% if one is t %}5{% endif %}{% if ten == 10 %}6{% endif %}
{% if 1 in l and 5 not in l %}1{% endif %}{% if "a" in "cat" %}2{% endif %}{% if "a" in d %}3{% endif %}{% if one in s %}4{% endif %}{% if one not in s %}5{% endif %}{% if 1 in none %}6{% endif %}
{% if one < 2 %}1{% endif %}{% if "a" < "b" %}2{% endif %}{% if one < "b" %}3{% endif %}{% if none > 1 %}4{% endif %}{% if dt > noon %}5{% endif %}{% if date > dt %}6{% endif %}{% if l > el %}7{% endif %}
{% if not t or t and not f %}1{% endif %}{% if f and t or t %}2{% endif %}{% if not f == t %}3{% endif %}{% if f == f == t %}4{% endif %}{% if not 1 in l %}5{% endif %}{% if 1 in l == t %}6{% endif %}
{% if t %}a{% elif f %}b{% else %}c{% endif %}{% if f %}a{% elif t %}b{% else %}c{% endif %}{% if f %}a{% elif f %}b{% else %}c{% endif %}
{% csrf_token %}|{% load static from static %}{% load static author %}
{% if t %}
{% if %}{% endif %}
{% if a b %}{% endif %}
{% for x l %}{% endfor %}
{{ a.b..c }}
{{ a|lower:"x" }}
{{ a|cut }}
{{ a|nope }}
{{ }}
{% nope %}
{% endif %}
{% load os %}
{{ a b }}
{{ _a }}
{{ "a }}
{% include %}
{% with %}{% endwith %}
{% block a %}{% endblock %}{% block a %}{% endblock %}
{% block a %}x{% endblock b %}
{{ "x" }}{% extends "a" %}
""".strip("\n").split("\n")

BASE = "[{% block a %}base a{% endblock %}|{% block b %}base b {{ s }}{% block c %}base c{% endblock %}{% endblock %}]"
TREES = [
    {"base": BASE, "t": "ignored{% extends 'base' %}{% block a %}<{{ block.super }}>{% endblock %} also ignored {% block zz %}never{% endblock %}"},
    {"base": BASE, "mid": "{% extends 'base' %}{% block a %}mid({{ block.super }}){% endblock %}{% block c %}mid c{% endblock %}",
     "t": "{% extends 'mid' %}{% block a %}top({{ block.super|upper }}){% endblock %}"},
    {"base": BASE, "t": "{% extends name %}{% block c %}{% with x=1 %}{{ x }}{{ block.super }}{% endwith %}{% endblock %}"},
    {"inc": "({{ s }}{{ x }}{{ y }})", "t": "{% with y=2 %}{% include 'inc' %}{% include 'inc' with x=l.0 %}{% include 'inc' with x=5 only %}{% include incname %}{{ x }}{% endwith %}"},
    {"inc": "{% extends 'base' %}{% block a %}inc a{% endblock %}", "base": BASE, "t": "{% extends 'base' %}{% block a %}{% include 'inc' %}{% endblock %}{% block b %}mine{% endblock %}"},
    {"node": "{{ n.n }}{% for k in n.kids %}<{% include 'node' with n=k %}>{% endfor %}", "t": "{% include 'node' with n=tree %}"},
    {"t": "{% include 'gone' %}"}, {"t": "{% extends 'gone' %}"}, {"t": "{% if f %}{% include 'gone' %}{% endif %}fine"},
    {"inc": "{% autoescape off %}{{ s }}{% endautoescape %}{{ s }}", "t": "{% autoescape off %}{% include 'inc' %}{% endautoescape %}{% include 'inc' only %}"},
]


# Where the engine differs on purpose, or where copying Django isn't worth it.
KNOWN = {
    '{{ sl|truncatechars_html:20 }}': "Django drops the text after the last tag when it ends in a bare &",
    '{{ sl|truncatewords_html:2 }}': "Django drops the text after the last tag when it ends in a bare &",
    '{{ sl|truncatewords_html:9 }}': "Django drops the text after the last tag when it ends in a bare &",
    '{{ date|date:"U" }}': "Django takes a date's midnight in the server's own time zone; here it is UTC",
    '{{ rows|dictsort:0 }}': "Django raises KeyError; here it is empty, as for any key that isn't there",
    '{{ safe|safeseq|join:"" }}': "Django turns the list into its Python text when the input is one safe string",
    '{{ safe|escapeseq|join:"" }}': "the same",
    "{{ sl|striptags }}": "Python's HTML parser adds a ; to an entity that lacks one",
    "{{ a.b..c }}": "Django accepts it and always shows nothing; here it is an error to fix",
}


def case(templates, context, layer=0):
    files = [{"name": k, "source": v, "layer": layer} for k, v in templates.items()]
    return {"templates": files, "context": context, "render": "t", "now": NOW}


def handwritten():
    for f in " ".join(FILTERS).replace('", "', '",~"').split():
        for v in VALUES:
            source = "{{ " + v + "|" + f.replace("~", " ") + " }}"
            yield source, case({"t": source}, VALUES)
    for s in SNIPPETS:
        yield s, case({"t": s}, VALUES)
    more = VALUES | {"name": "base", "incname": "inc", "tree": {"n": 1, "kids": [{"n": 2, "kids": [{"n": 3, "kids": []}]}, {"n": 4, "kids": []}]}}
    for tree in TREES:
        yield repr(tree), case(tree, more)
    layered = case({"base": "{% extends 'base' %}{% block a %}theme({{ block.super }}){% endblock %}", "t": "{% extends 'base' %}{% block c %}page{% endblock %}"}, more)
    layered["templates"].append({"name": "base", "source": BASE, "layer": 2})
    yield "a theme's base extends the built-in base", layered


# --- Webstead's templates, with random data -----------------------------------------------------

WORDS = ["Ride", "a <b>bold</b> claim", "it's & \"quoted\"", "", "héllo ✓", "https://example.com/x?y=1&z=2", "note", "like", "article", "photo", "activity", "a longer piece of text that goes on for a while, past where most summaries are cut off, and then on"]


class Shapes:
    """What each name holds, learned from how templates use it anywhere."""

    def __init__(self, sources):
        everything = "\n".join(sources)
        tags = "\n".join(re.findall(r"\{[%{].*?[%}]\}", everything))
        self.lists = set(re.findall(r"\bin ([\w.]*?)(\w+)(?:\|\w+[^ %]*)?(?: reversed)? %\}", tags) and [m[1] for m in re.findall(r"\{% for [^%]*? in ([\w.]*?)(\w+)", tags)])
        self.dates = {m for m in re.findall(r"(\w+)\|date", tags)}
        self.pairs = {m for m in re.findall(r"\{% for \w+, \w+ in [\w.]*?(\w+)", tags)}
        self.parents = set(re.findall(r"\b(\w+)\.(?=[a-z])", tags)) - {"forloop", "block"}


class Lazy(Thing):
    """Makes up a value for a name the first time it is asked for, and keeps it."""

    def __init__(self, rnd, shapes, depth=0):
        super().__init__()
        self.rnd, self.shapes, self.depth = rnd, shapes, depth

    def __contains__(self, key):
        return self._make(key)

    def __bool__(self):
        return True

    def __str__(self):
        return self["__str__"]

    def __getitem__(self, key):
        if not self._make(key):
            raise KeyError(key)
        return dict.__getitem__(self, key)

    def get(self, key, default=None):
        return self[key] if key in self else default

    def _make(self, key):
        if not isinstance(key, str) or key in ("items", "resolve_expression", "do_not_call_in_templates", "alters_data"):
            return dict.__contains__(self, key)
        if key in self.__dict__.setdefault("gone", set()):
            return False
        if dict.__contains__(self, key):
            return True
        r = self.rnd
        if key != "__str__" and r.random() < 0.06:
            self.gone.add(key)
            return False
        self[key] = self._value(key)
        return True

    def _value(self, key):
        r, s = self.rnd, self.shapes
        if key == "__str__":
            return r.choice(WORDS)
        if r.random() < 0.08:
            return None
        if key in s.dates:
            day = f"20{r.randint(20, 27)}-{r.randint(1, 12):02}-{r.randint(1, 28):02}"
            return to_python({"$date": day + r.choice(["T09:05:00+00:00", "T00:00:00+00:00", "T18:30:15+00:00"])})
        if key == "all" or key in s.lists:
            if self.depth > 5:
                return Many()
            if key in s.pairs:
                return Many(Many([r.choice(WORDS), r.choice(WORDS)]) for _ in range(r.randint(0, 3)))
            return Many(Lazy(r, s, self.depth + 1) if r.random() < 0.97 else r.choice(WORDS) for _ in range(r.randint(0, 3)))
        if key in s.parents and self.depth < 6:
            return Lazy(r, s, self.depth + 1)
        kind = r.random()
        if re.search(r"count|total|number|minutes|percent|size|level|pages?$", key):
            return r.choice([0, 1, 2, 17, 1234, 59.2])
        if kind < 0.6:
            return r.choice(WORDS)
        return r.choice([True, False, 0, 1, 7, 3.5, mark_safe("<p>safe &amp; sound</p>")])


def to_json(v):
    if isinstance(v, dict):
        return {k: to_json(x) for k, x in dict.items(v)}
    if isinstance(v, list):
        return [to_json(x) for x in v]
    if isinstance(v, real_datetime.date):
        return {"$date": v.isoformat()}
    if hasattr(v, "__html__"):
        return {"$safe": str(v)}
    return v


def webstead(root, rounds, seed):
    app = {}
    for templates in sorted(root.glob("*/templates")):
        if templates.parent.name not in ("site_admin", "themes"):
            app |= {p.relative_to(templates).as_posix(): p.read_text() for p in templates.rglob("*") if p.suffix in (".html", ".svg", ".txt", ".xml")}

    def theme(path):
        return {p.relative_to(path).as_posix(): p.read_text() for p in path.rglob("*") if p.is_file()}

    builtin = theme(root / "themes/webstead-default-2026/templates")
    workbench = theme(root / "examples/themes/workbench/templates")
    shapes = Shapes([*app.values(), *builtin.values(), *workbench.values()])
    for label, layers in (("built-in", [app, builtin]), ("workbench", [workbench, app, builtin])):
        files = [{"name": n, "source": s, "layer": i} for i, layer in enumerate(layers) for n, s in layer.items()]
        for name in sorted(layers[0] if label == "workbench" else {**app, **builtin}):
            for n in range(rounds):
                rnd = random.Random(f"{seed}/{label}/{name}/{n}")
                lazy = Lazy(rnd, shapes)
                c = {"templates": files, "render": name, "now": NOW}
                draw(c, lazy)
                c["context"] = to_json(lazy)
                yield f"{label} {name} #{n}", c


def draw(case, lazy):
    """Render once so that everything the template asks for gets a value."""
    layers = {}
    for f in case["templates"]:
        layers.setdefault(f["layer"], {})[f["name"]] = f["source"]
    loaders = [("django.template.loaders.locmem.Loader", layers[k]) for k in sorted(layers)]
    engine = Engine(loaders=loaders, libraries={n: "ichor_empty" for n in NAMES}, builtins=["ichor_tags", "django.templatetags.static"])
    context = Context()
    context.dicts.append(lazy)
    try:
        engine.get_template(case["render"]).render(context)
    except Exception:
        pass


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--webstead", type=Path)
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--seed", default="1")
    p.add_argument("--show", type=int, default=25)
    a = p.parse_args()
    cases = list(handwritten())
    if a.webstead:
        cases += webstead(a.webstead, a.rounds, a.seed)
    with tempfile.TemporaryDirectory() as tmp:
        binary = f"{tmp}/dtl_run"
        subprocess.run(["blood", "build", "dtl_run.main", "-o", binary], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        results = []
        for i in range(0, len(cases), 200):
            Path(tmp, "in.json").write_text(json.dumps([c for _, c in cases[i : i + 200]]))
            subprocess.run([binary, f"{tmp}/in.json", f"{tmp}/out.json"], check=True)
            results += json.loads(Path(tmp, "out.json").read_text())
    same = refused = pages = drawn = known = 0
    wrong, gentler = [], []
    for (label, c), got in zip(cases, results, strict=True):
        ok, text = with_django(c)
        if "#" in label and label.startswith(("built-in ", "workbench ")):
            pages += 1
            drawn += ok
        if ok == got["ok"] and (not ok or text == got["text"]):
            same += 1
            refused += not ok
        elif not ok and got["ok"] and text.startswith(("AttributeError", "TypeError")):
            gentler.append((label, text))  # Django crashes on data of the wrong type
        elif label in KNOWN:
            known += 1
        else:
            wrong.append((label, ok, text, got))
    print(f"{len(cases)} cases: {same} the same ({refused} of them refused by both), {known} known differences, {len(wrong)} different")
    print(f"{len(gentler)} more crash Django with an AttributeError or TypeError, and render in Ichor")
    if pages:
        print(f"{pages} of the cases are Webstead templates; Django rendered {drawn} of them")
    for label, ok, text, got in wrong[: a.show]:
        print(f"\n--- {label[:200]}")
        at = next((i for i, (x, y) in enumerate(zip(text, got["text"])) if x != y), min(len(text), len(got["text"]))) if ok and got["ok"] else 0
        at = max(0, at - 60)
        print("  django:", "" if ok else "FAILS ", repr(text[at : at + 200]))
        print("  ichor: ", "" if got["ok"] else "FAILS ", repr(got["text"][at : at + 200]))
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
