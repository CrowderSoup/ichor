#!/usr/bin/env python3
"""Write app/builtin.blood: the built-in theme, the site's own templates and static files, and what
the MCP server says about them, the connectors and plugins, and the version. Run it after changing anything in builtin/, connectors/ or plugins/, or the version in package.json.

A Worker has no disk, and these must work when storage doesn't, so they are part of the module.
"""
import base64
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "builtin"


def literal(text: str) -> str:
    out = text.replace("\\", "\\\\").replace('"', '\\"').replace("$", "$$").replace("\r", "\\r").replace("\t", "\\t").replace("\n", "\\n")
    assert all(c.isprintable() or c == " " or ord(c) > 127 for c in out), "a control character needs escaping"
    return f'"{out}"'


def files(folder: Path) -> dict[str, str]:
    return {p.relative_to(folder).as_posix(): p.read_text() for p in sorted(folder.rglob("*")) if p.is_file() and p.suffix != ".png"}


def lookup(name: str, doc: str, found: dict[str, str]) -> str:
    arms = "".join(f"        {literal(path)} => .Some({literal(text)}),\n" for path, text in found.items())
    return f"/// {doc}\npub fn {name}(path: str) -> Option<str> {{\n    match path {{\n{arms}        _ => .None,\n    }}\n}}\n\n"


theme = {p: t for p, t in files(SOURCE / "theme").items() if p == "theme.json" or p.startswith(("templates/", "static/"))}
manifest = {p: {"sha256": hashlib.sha256(t.encode()).hexdigest(), "size": len(t.encode())} for p, t in theme.items()}
out = "/// Written by tools/embed.py from builtin/. Don't edit.\nnamespace ichor.builtin\n\n"
out += lookup("theme_file", "A file of the built-in theme.", theme)
out += lookup("site_template", "One of the site's own templates, which every theme can include or replace.", files(SOURCE / "site"))
version = lambda m: f"/static/{m[1]}?v={hashlib.sha256((SOURCE / 'static' / m[1]).read_bytes()).hexdigest()[:10]}"
admin = {p: re.sub(r"\{% admin_static '([^']+)' %\}", version, t) for p, t in files(SOURCE / "admin").items()}
out += lookup("admin_template", "A template under site_admin/, which no theme can replace.", admin)
out += lookup("site_static", "A file under /static/.", files(SOURCE / "static"))
icons = {p.relative_to(SOURCE / "static").as_posix(): base64.b64encode(p.read_bytes()).decode() for p in sorted((SOURCE / "static").rglob("*.png"))}
out += lookup("site_picture", "A PNG under /static/, in base64.", icons)
out += lookup("guide", "A text that the MCP server gives agents to read.", files(SOURCE / "docs"))
out += f"/// The built-in theme's files, as a revision's `files`.\npub fn manifest() -> str {{ {literal(json.dumps(manifest))} }}\n\n"
for name, doc in (("contract", "What get_theme_contract answers."), ("tools", "The MCP tools and the scopes each needs."), ("prompts", "The MCP prompts and the scopes each needs.")):
    data = json.loads((SOURCE / f"{name}.json").read_text())
    out += f"/// {doc}\npub fn {name}() -> str {{ {literal(json.dumps(data, ensure_ascii=False))} }}\n\n"
code = lambda folder: {p: json.dumps(json.loads(t)) if p.endswith(".json") else t for p, t in files(ROOT / folder).items()}
connectors = code("connectors")
plugins = code("plugins")
out += lookup("connector_file", "A file of a connector that comes with Ichor, such as bluesky/connector.js.", connectors)
out += f"/// The names of the connectors that come with Ichor.\npub fn connectors() -> Vec<str> {{ [{', '.join(literal(p.split('/')[0]) for p in connectors if p.endswith('/connector.json'))}] }}\n\n"
out += lookup("plugin_file", "A file of a plugin that comes with Ichor, such as goals/plugin.json.", plugins)
out += f"/// The names of the plugins that come with Ichor.\npub fn plugins() -> Vec<str> {{ [{', '.join(literal(p.split('/')[0]) for p in plugins if p.endswith('/plugin.json'))}] }}\n\n"
out += f"/// The version of Ichor, from package.json.\npub fn version() -> str {{ {literal(json.loads((ROOT / 'package.json').read_text())['version'])} }}\n"
(ROOT / "app/builtin.blood").write_text(out)
print(f"app/builtin.blood: {len(out)} bytes, {len(theme)} theme files")
