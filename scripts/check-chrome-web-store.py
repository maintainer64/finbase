"""Finbase-specific release checks on the actual archive. No third-party dependencies."""
import json
import re
import stat
import struct
import sys
from html.parser import HTMLParser
from zipfile import ZipFile

HOSTS = {
    "https://www.tbank.ru/*", "https://*.online.sberbank.ru/*",
    "https://bank.yandex.ru/*", "https://ourcdn-ext.prod.yb.yandex.net/*",
    "https://lavka.yandex.ru/*", "https://lifemart.ru/*", "https://api.lifemart.ru/*",
}
ICONS = {str(px): f"icons/icon-{px}.png" for px in (16, 32, 48, 128)}
CSP = ("default-src 'self'; script-src 'self'; object-src 'none'; frame-src 'none'; "
       "base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "connect-src 'self' https: http://localhost:* http://127.0.0.1:*; form-action 'none'")


def check(condition, message):
    if not condition:
        raise SystemExit(f"Store preflight failed: {message}")


class EntryPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = set()
        self.in_script = False

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        check(not any(key.startswith("on") for key in fields), "inline handler")
        check(tag not in {"iframe", "base", "object", "embed", "form"}, "unexpected HTML element")
        if tag == "script" or tag == "link":
            script = tag == "script"
            self.in_script = script
            check(fields.get("type") == "module" if script else fields.get("rel") == "stylesheet",
                  "unexpected script or link")
            path = fields.get("src" if script else "href") or ""
            suffix = "js" if script else "css"
            check(re.fullmatch(r"/assets/[\w-]+\." + suffix, path), "external or inline resource")
            self.assets.add(path[1:])
        elif "src" in fields or fields.get("href", "#") != "#":
            check(False, "unexpected HTML URL")

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_script = False

    def handle_data(self, data):
        check(not self.in_script or not data.strip(), "inline script")


def check_package(archive, version):
    entries = archive.infolist()
    names = set(archive.namelist())
    check(len(entries) == len(names) and archive.testzip() is None, "duplicate entry or CRC error")
    check(all(not stat.S_ISLNK(item.external_attr >> 16) for item in entries), "symlink")
    check({"manifest.json", "index.html", "service-worker.js"} <= names, "missing root file")
    manifest = json.loads(archive.read("manifest.json"))
    check(manifest["name"] == "Finbase" and manifest["manifest_version"] == 3, "manifest")
    check(manifest["version"] == version and manifest["minimum_chrome_version"] == "120", "version")
    check(0 < len(manifest["description"]) <= 132, "description length")
    check(manifest["action"] == {"default_popup": "index.html"}, "popup")
    check(manifest["background"] == {"type": "module", "service_worker": "service-worker.js"}, "worker")
    check(set(manifest["permissions"]) == {"storage", "declarativeNetRequestWithHostAccess"}, "permissions")
    check(manifest["optional_permissions"] == ["cookies"], "optional API access")
    check(set(manifest["optional_host_permissions"]) == HOSTS, "source hosts")
    check(manifest["content_security_policy"] == {"extension_pages": CSP}, "CSP")
    check(set(manifest) == {"name", "version", "manifest_version", "description", "minimum_chrome_version",
                            "action", "background", "icons", "permissions", "optional_permissions",
                            "optional_host_permissions", "content_security_policy"}, "unexpected manifest key")
    check(manifest["icons"] == ICONS, "icon paths")
    page = EntryPage()
    page.feed(archive.read("index.html").decode())
    page.close()
    check({path.split(".")[-1] for path in page.assets} == {"css", "js"}, "missing JS or CSS")
    check(names == {"manifest.json", "index.html", "service-worker.js", *ICONS.values(), *page.assets},
          "missing or unreferenced file")
    for size, name in ICONS.items():
        png = archive.read(name)
        check(png.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II", png[16:24]) == (int(size),) * 2,
              f"icon size for {name}")
    # Heuristics for regressions in the compiled output. The PocketBase SDK
    # declares a method named 'async import(...)', not a dynamic import.
    for name in names - set(ICONS.values()):
        source = archive.read(name).decode()
        check(not re.search(r"-----BEGIN [\w ]*PRIVATE KEY-----|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}|gh[pousr]_[\w]{30,}",
                            source), f"possible secret in {name}")
        if name.endswith(".js"):
            check(not re.search(r"\b(?:eval|Function|importScripts|(?<!async )import)\s*\(|\bWebAssembly\b|"
                                r"createElement\(\s*['\"\x60]script['\"\x60]|chrome\.(?:scripting|tabs\.query)\b",
                                source), f"dynamic code or unexpected API in {name}")
        if name.endswith(".css"):
            check(not re.search(r"@import\b|url\(\s*['\"]?(?:https?:)?//", source, re.I), "remote stylesheet resource")
    print(f"Store preflight passed for Finbase {version} ({len(names)} files)")


if __name__ == "__main__":
    with ZipFile(sys.argv[1]) as package:
        check_package(package, sys.argv[2])
