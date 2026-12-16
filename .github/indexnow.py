"""Notify IndexNow about deployed, canonical pages on this static Pages site."""
import json
import os
import re
import subprocess
import time
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

HOST = "junaydelahi.dev"
ROOT = f"https://{HOST}/"
KEY = "9bbd3078865c4363ae3907c4bb4a95b2"
KEY_URL = ROOT + KEY + ".txt"
ENDPOINT = "https://api.indexnow.org/indexnow"


def git(*args):
    return subprocess.check_output(["git", *args])


def blob(ref, path):
    return git("show", f"{ref}:{path}")


def sitemap(data):
    pages = {}
    for loc in ElementTree.fromstring(data).findall("{*}url/{*}loc"):
        url = (loc.text or "").strip()
        path = url.removeprefix(ROOT)
        # Accept only this site's public static HTML routes, never arbitrary Git paths.
        if not url.startswith(ROOT) or not re.fullmatch(r"(?:[\w-]+/)*(?:[\w-]+\.html)?", path):
            raise ValueError(f"Unexpected sitemap URL: {url!r}")
        pages[url] = path + "index.html" if not path or path.endswith("/") else path
    if not pages:
        raise ValueError("Empty sitemap")
    return pages


class Page(HTMLParser):
    def __init__(self, url, data):
        super().__init__()
        self.url = url
        self.assets = set()
        self.canonical = []
        self.hidden = False
        self.feed(data.decode("utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "link" and "canonical" in (a.get("rel") or "").lower().split():
            self.canonical.append(urljoin(self.url, a.get("href") or ""))
        if tag == "meta" and (a.get("name") or "").lower() in ("robots", "bingbot"):
            self.hidden |= bool(re.search(r"\b(noindex|none)\b", a.get("content") or "", re.I))
        if tag == "meta" and (a.get("property") or a.get("name")) in ("og:image", "twitter:image"):
            self.asset(self.url, a.get("content"))
        for key in ("src", "href", "poster"):
            self.asset(self.url, a.get(key))
        for item in (a.get("srcset") or "").split(","):
            if item.strip():
                self.asset(self.url, item.split()[0])

    def asset(self, base, value):
        if not value or value.startswith(("#", "data:")):
            return
        url = urljoin(base, value)
        path = urlsplit(url).path.lstrip("/")
        if url.startswith(ROOT) and path.startswith(("assets/", "fonts/", "css/", "js/")):
            self.assets.add(path)

    def affected(self, changed):
        # Include fonts and images loaded through the site's shared stylesheets.
        for path in list(self.assets):
            if re.fullmatch(r"css/[\w-]+\.css", path):
                css = blob("HEAD", path).decode()
                for value in re.findall(r"""url\(\s*['"]?([^'")\s]+)""", css):
                    self.asset(ROOT + path, value)
        return bool(self.assets & changed)


def select(current, base, full):
    old, changed = {}, set()
    if base:
        if not re.fullmatch("[0-9a-f]{40}", base):
            raise ValueError("Invalid base commit")
        old = sitemap(blob(base, "sitemap.xml"))
        changed = set(git("diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--")
                      .decode(errors="surrogateescape").split("\0"))
    selected = {}
    for url, path in current.items():
        data = blob("HEAD", path)
        page = Page(url, data)
        if page.hidden or page.canonical != [url]:
            raise ValueError(f"Check indexing directives or canonical for {url}")
        if full or url not in old or path in changed or page.affected(changed):
            selected[url] = data
    for url in old.keys() - current.keys():
        path = old[url]
        if path in changed and not git("ls-tree", "HEAD", "--", path):
            previous = Page(url, blob(base, path))
            if not previous.hidden and previous.canonical == [url]:
                selected[url] = None
    return selected


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


http = build_opener(NoRedirect)


def verify(url, expected):
    for attempt in range(12):
        try:
            with http.open(Request(url, headers={"Cache-Control": "no-cache"}), timeout=15) as r:
                if r.status == 200 and r.read() == expected:
                    if "noindex" in r.headers.get("X-Robots-Tag", "").lower():
                        raise ValueError(f"X-Robots-Tag blocks indexing: {url}")
                    print(f"HTTP 200 verified {url}")
                    return
                reason = f"HTTP {r.status}, content differs"
        except HTTPError as exc:
            if expected is None and exc.code in (404, 410):
                print(f"HTTP {exc.code} verified removal {url}")
                return
            reason = str(exc)
        except (URLError, TimeoutError) as exc:
            reason = str(exc)
        print(f"Waiting for {url} ({reason})")
        if attempt < 11:
            time.sleep(10)
    raise RuntimeError(f"Deployment mismatch for {url}: {reason}")


def submit(urls):
    payload = dict(host=HOST, key=KEY, keyLocation=KEY_URL, urlList=urls)
    request = Request(ENDPOINT, data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json; charset=utf-8"})
    print(f"Submitting {len(urls)} URLs", *urls, sep="\n")
    try:
        with http.open(request, timeout=30) as response:
            status = response.status
            print(f"IndexNow HTTP {status} {response.reason}, body={response.read(500)!r}")
    except HTTPError as exc:
        reasons = {400: "invalid payload", 403: "key verification failed",
                   422: "host or key mismatch", 429: "rate limited, wait before retrying"}
        raise SystemExit(f"IndexNow HTTP {exc.code}: {reasons.get(exc.code, exc.reason)} "
                         f"{exc.read(500)!r}") from exc
    if status not in (200, 202):
        raise SystemExit(f"Unexpected IndexNow status {status}")
    print("Submission accepted" if status == 200 else "Received, key validation pending")


def main():
    data = blob("HEAD", "sitemap.xml")
    verify(ROOT + "sitemap.xml", data)
    pages = sitemap(data)
    print(f"Live sitemap contains {len(pages)} URLs")
    selected = select(pages, os.getenv("BASE_SHA"), os.getenv("FULL") == "true")
    if not selected:
        print("No changed public pages. Skipping IndexNow.")
        return
    verify(KEY_URL, KEY.encode())
    for url, expected in selected.items():
        verify(url, expected)
    submit(list(selected))


if __name__ == "__main__":
    main()
