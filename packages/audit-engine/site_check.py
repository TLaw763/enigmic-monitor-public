#!/usr/bin/env python3
"""Pre-launch audit for websites and web apps.

Standard library only. Checks a site for SEO, metadata, indexing and
production-hygiene defects, then reports findings grouped by severity.

Console errors and true transfer sizes require --browser, which uses Playwright
if it is installed.

Usage:
    python3 site-check.py https://staging.example.com
    python3 site-check.py https://staging.example.com --browser --json
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import secrets
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib import error, parse, request
from xml.etree import ElementTree
import ipaddress
import os
import socket

def _is_blocked_ip(addr: str) -> bool:
    try:
        ip = ipaddress.ip_address(addr.split("%", 1)[0])
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return not ip.is_global or ip.is_multicast


def _install_private_address_guard() -> None:
    """AUDIT_BLOCK_PRIVATE=1 (the public demo): never connect to a private,
    loopback or link-local address. Every connection, redirects included,
    resolves through getaddrinfo, and the connect uses the addresses checked
    here, so a re-pointed DNS name can't reach the LAN either."""
    original = socket.getaddrinfo

    def guarded(host, *args, **kwargs):
        results = original(host, *args, **kwargs)
        for _family, _type, _proto, _canon, sockaddr in results:
            if _is_blocked_ip(str(sockaddr[0])):
                raise OSError(f"Blocked private address for {host}")
        return results

    socket.getaddrinfo = guarded


if os.environ.get("AUDIT_BLOCK_PRIVATE") == "1":
    _install_private_address_guard()

USER_AGENT = "site-check/1.0 (+pre-launch audit)"
TIMEOUT = 20
WORKERS = 8

BLOCKER, HIGH, MEDIUM = "blocker", "high", "medium"
SEVERITY_ORDER = [BLOCKER, HIGH, MEDIUM]

# Titles that mean nobody set a title.
DEFAULT_TITLES = {
    "vite + react",
    "vite + react + ts",
    "vite app",
    "react app",
    "create next app",
    "next.js",
    "untitled",
    "document",
    "home",
    "index",
    "my app",
    "svelte + vite app",
    "nuxt app",
}

# Below this many characters of rendered body text, assume nothing was served.
MIN_BODY_TEXT = 200

# Fingerprints of raw framework and web-server error pages. Wording alone is a
# weak signal, since a well-designed 404 also says "not found"; the stronger
# tell is the absence of navigation, checked separately.
RAW_ERROR_MARKERS = (
    "cannot get /",
    "not found</pre>",
    "error response",
    "error code:",
    "application error",
    "internal server error",
    "nginx/",
    "apache/",
    "this page could not be found",
    "server error in '/' application",
)

SKIP_TEXT_TAGS = {"script", "style", "noscript", "template", "svg"}
ICON_RELS = {"icon", "shortcut icon", "apple-touch-icon", "mask-icon"}


@dataclass
class Finding:
    severity: str
    code: str
    title: str
    detail: str = ""
    url: str = ""


@dataclass
class Response:
    url: str
    status: int
    headers: dict
    body: bytes
    transfer_bytes: int
    error: str = ""

    @property
    def ok(self) -> bool:
        return 200 <= self.status < 300

    def text(self) -> str:
        return self.body.decode("utf-8", errors="replace")


@dataclass
class Page:
    url: str
    status: int = 0
    title: str = ""
    description: str = ""
    canonical: str = ""
    og_image: str = ""
    lang: str = ""
    h1_count: int = 0
    h1_texts: list = field(default_factory=list)
    body_text_len: int = 0
    img_total: int = 0
    imgs_missing_alt: list = field(default_factory=list)
    script_srcs: list = field(default_factory=list)
    links: list = field(default_factory=list)
    has_icon_link: bool = False
    jsonld_blocks: list = field(default_factory=list)
    jsonld_invalid: int = 0
    empty_mount: bool = False
    fetch_error: str = ""


# --------------------------------------------------------------------------
# Fetching
# --------------------------------------------------------------------------


def _decode_body(raw: bytes, encoding: str) -> bytes:
    encoding = (encoding or "").lower()
    if not encoding or encoding == "identity":
        return raw
    try:
        if "gzip" in encoding:
            return gzip.decompress(raw)
        if "deflate" in encoding:
            try:
                return zlib.decompress(raw)
            except zlib.error:
                return zlib.decompress(raw, -zlib.MAX_WBITS)
    except (OSError, EOFError, zlib.error):
        # Truncated or mislabeled compression — use raw bytes; callers may retry
        # without Accept-Encoding when the payload is not usable.
        return raw
    return raw


def _looks_like_xml(body: bytes) -> bool:
    sample = body.lstrip()[:256]
    return sample.startswith(b"<?xml") or sample.startswith(b"<")


def fetch_sitemap(url: str) -> Response:
    """Fetch sitemap XML, retrying without compression when decoding fails."""
    resp = fetch(url, max_bytes=2_000_000)
    if resp.error or not _looks_like_xml(resp.body):
        retry = fetch(
            url,
            max_bytes=2_000_000,
            extra_headers={"Accept-Encoding": "identity"},
        )
        if retry.ok and _looks_like_xml(retry.body):
            return retry
    return resp


def fetch(url: str, method: str = "GET", extra_headers: dict | None = None,
          max_bytes: int = 4_000_000) -> Response:
    """Fetch a URL. Never raises; failures come back as a Response with a status."""
    headers = {
        "User-Agent": USER_AGENT,
        # Deliberately no brotli: decompressing it needs a third-party module.
        "Accept-Encoding": "gzip, deflate",
        "Accept": "*/*",
    }
    if extra_headers:
        headers.update(extra_headers)

    req = request.Request(url, method=method, headers=headers)
    try:
        with request.urlopen(req, timeout=TIMEOUT) as resp:
            raw = resp.read(max_bytes) if method != "HEAD" else b""
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            declared = hdrs.get("content-length")
            transfer = int(declared) if declared and declared.isdigit() else len(raw)
            return Response(
                url=resp.geturl(),
                status=resp.status,
                headers=hdrs,
                body=_decode_body(raw, hdrs.get("content-encoding", "")),
                transfer_bytes=transfer,
            )
    except error.HTTPError as exc:
        raw = exc.read(max_bytes) if method != "HEAD" else b""
        hdrs = {k.lower(): v for k, v in (exc.headers or {}).items()}
        return Response(
            url=url,
            status=exc.code,
            headers=hdrs,
            body=_decode_body(raw, hdrs.get("content-encoding", "")),
            transfer_bytes=len(raw),
        )
    except Exception as exc:  # DNS, TLS, timeout, malformed URL
        return Response(url=url, status=0, headers={}, body=b"",
                        transfer_bytes=0, error=f"{type(exc).__name__}: {exc}")


# --------------------------------------------------------------------------
# HTML parsing
# --------------------------------------------------------------------------


class PageParser(HTMLParser):
    """Pulls every signal the audit needs out of one HTML document."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.page = Page(url="")
        self._skip_depth = 0
        self._in_title = False
        self._in_h1 = False
        self._h1_buf: list = []
        self._in_jsonld = False
        self._jsonld_buf: list = []
        self._text_len = 0

    def handle_starttag(self, tag, attrs):
        attrs_d = {k.lower(): (v or "") for k, v in attrs}
        page = self.page

        if tag in SKIP_TEXT_TAGS:
            self._skip_depth += 1

        if tag == "html":
            page.lang = attrs_d.get("lang", "").strip()

        elif tag == "title":
            self._in_title = True

        elif tag == "meta":
            name = attrs_d.get("name", "").lower()
            prop = attrs_d.get("property", "").lower()
            content = attrs_d.get("content", "").strip()
            if name == "description" and not page.description:
                page.description = content
            elif prop in ("og:image", "og:image:url") and not page.og_image:
                page.og_image = content
            elif name == "twitter:image" and not page.og_image:
                page.og_image = content

        elif tag == "link":
            rel = attrs_d.get("rel", "").lower().strip()
            href = attrs_d.get("href", "").strip()
            if rel == "canonical" and not page.canonical:
                page.canonical = href
            if rel in ICON_RELS:
                page.has_icon_link = True

        elif tag == "h1":
            page.h1_count += 1
            self._in_h1 = True
            self._h1_buf = []

        elif tag == "img" and self._skip_depth == 0:
            # Images inside <noscript> or <template> are not rendered, so an
            # absent alt there is not a real defect.
            page.img_total += 1
            if "alt" not in attrs_d:
                srcset = (attrs_d.get("srcset") or attrs_d.get("data-srcset") or "")
                first = srcset.split(",")[0].strip().split(" ")[0]
                src = (attrs_d.get("src") or attrs_d.get("data-src")
                       or first or "(inline or JS-assigned source)")
                page.imgs_missing_alt.append(src[:120])

        elif tag == "script":
            if attrs_d.get("type", "").lower() == "application/ld+json":
                self._in_jsonld = True
                self._jsonld_buf = []
            src = attrs_d.get("src", "").strip()
            if src:
                page.script_srcs.append(src)

        elif tag == "a":
            href = attrs_d.get("href", "").strip()
            if href:
                page.links.append(href)

    def handle_endtag(self, tag):
        if tag in SKIP_TEXT_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        if tag == "title":
            self._in_title = False
        elif tag == "h1" and self._in_h1:
            self._in_h1 = False
            text = " ".join("".join(self._h1_buf).split())
            if text:
                self.page.h1_texts.append(text[:100])
        elif tag == "script" and self._in_jsonld:
            self._in_jsonld = False
            blob = "".join(self._jsonld_buf).strip()
            if blob:
                self.page.jsonld_blocks.append(blob)
                try:
                    json.loads(blob)
                except json.JSONDecodeError:
                    self.page.jsonld_invalid += 1

    def handle_data(self, data):
        if self._in_title:
            self.page.title += data
        if self._in_h1:
            self._h1_buf.append(data)
        if self._in_jsonld:
            self._jsonld_buf.append(data)
        if self._skip_depth == 0:
            self._text_len += len(data.strip())

    def finish(self, url: str) -> Page:
        page = self.page
        page.url = url
        page.title = " ".join(page.title.split())
        page.body_text_len = self._text_len
        return page


EMPTY_MOUNT_RE = re.compile(
    r"<div[^>]+id=[\"'](?:root|app|__next|__nuxt)[\"'][^>]*>\s*</div>", re.I
)


def parse_page(url: str, html: str) -> Page:
    parser = PageParser()
    try:
        parser.feed(html)
    except Exception:
        pass  # Malformed HTML: keep whatever was parsed before the break.
    page = parser.finish(url)
    page.empty_mount = bool(EMPTY_MOUNT_RE.search(html))
    return page


# --------------------------------------------------------------------------
# Page discovery
# --------------------------------------------------------------------------


def same_origin(a: str, b: str) -> bool:
    pa, pb = parse.urlparse(a), parse.urlparse(b)
    return (pa.scheme, pa.netloc) == (pb.scheme, pb.netloc)


def normalise(url: str) -> str:
    parsed = parse.urlparse(url)
    path = parsed.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return parse.urlunparse((parsed.scheme, parsed.netloc, path, "", "", ""))


def sitemap_urls_from_robots(base: str) -> list[str]:
    """Return absolute sitemap URLs declared in robots.txt."""
    resp = fetch(parse.urljoin(base, "/robots.txt"), max_bytes=65_536)
    if not resp.ok:
        return []

    urls: list[str] = []
    for line in resp.text().splitlines():
        stripped = line.strip()
        if not stripped.lower().startswith("sitemap:"):
            continue
        url = stripped.split(":", 1)[1].strip()
        if url:
            urls.append(url)
    return urls


def sitemap_discovery_candidates(base: str, sitemap_url: str | None = None) -> list[str]:
    """Build an ordered, deduplicated list of sitemap URLs to try."""
    candidates: list[str] = []
    if sitemap_url:
        candidates.append(sitemap_url.strip())
    candidates.extend(sitemap_urls_from_robots(base))
    candidates.extend([
        parse.urljoin(base, "/sitemap_index.xml"),  # Yoast SEO, Rank Math
        parse.urljoin(base, "/sitemap.xml"),
        parse.urljoin(base, "/wp-sitemap.xml"),  # WordPress core
    ])

    seen: set[str] = set()
    ordered: list[str] = []
    for candidate in candidates:
        cleaned = candidate.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            ordered.append(cleaned)
    return ordered


BLOG_SITEMAP_MARKERS = ("post-sitemap", "blog-sitemap", "posts-sitemap")


def parse_exclude_paths(raw: str | None) -> list[str]:
    if not raw:
        return []
    parts = re.split(r"[\n,]+", raw)
    return [part.strip() for part in parts if part.strip()]


def url_excluded(url: str, exclude_paths: list[str]) -> bool:
    if not exclude_paths:
        return False
    path = parse.urlparse(normalise(url)).path or "/"
    for prefix in exclude_paths:
        normalized = prefix if prefix.startswith("/") else f"/{prefix}"
        normalized = normalized.rstrip("/") or "/"
        if normalized == "/":
            continue
        if path == normalized or path.startswith(f"{normalized}/"):
            return True
    return False


def filter_audit_urls(urls: list[str], exclude_paths: list[str]) -> list[str]:
    if not exclude_paths:
        return urls
    return [url for url in urls if not url_excluded(url, exclude_paths)]


def _skip_blog_post_sitemaps(exclude_paths: list[str]) -> bool:
    return any("blog" in prefix.lower() for prefix in exclude_paths)


def _sitemap_is_blog_posts(loc: str) -> bool:
    path = parse.urlparse(loc).path.lower()
    return any(marker in path for marker in BLOG_SITEMAP_MARKERS)


def _parse_sitemap_locs(xml_text: str) -> tuple[list[str], bool]:
    """Return (<loc> URLs, is_sitemap_index)."""
    try:
        root = ElementTree.fromstring(xml_text)
    except ElementTree.ParseError:
        return [], False

    tag = root.tag.rsplit("}", 1)[-1]
    found = [
        el.text.strip()
        for el in root.iter()
        if el.tag.rsplit("}", 1)[-1] == "loc" and el.text
    ]
    return found, tag == "sitemapindex"


def urls_from_sitemap(
    base: str,
    limit: int,
    sitemap_url: str | None = None,
    exclude_paths: list[str] | None = None,
) -> tuple:
    """Read a sitemap, following one level of sitemap index nesting."""
    max_child_sitemaps = 15
    exclude_paths = exclude_paths or []
    skip_blog_sitemaps = _skip_blog_post_sitemaps(exclude_paths)

    for candidate in sitemap_discovery_candidates(base, sitemap_url):
        resp = fetch_sitemap(candidate)
        if not resp.ok or resp.error:
            continue

        found, is_index = _parse_sitemap_locs(resp.text())
        if not found:
            continue

        if not is_index:
            filtered = filter_audit_urls(found, exclude_paths)
            if filtered:
                return filtered[:limit], candidate
            continue

        urls: list[str] = []
        for child in found[:max_child_sitemaps]:
            if skip_blog_sitemaps and _sitemap_is_blog_posts(child):
                continue
            child_resp = fetch_sitemap(child)
            if child_resp.ok and not child_resp.error:
                child_urls, _ = _parse_sitemap_locs(child_resp.text())
                urls.extend(child_urls)
            if len(filter_audit_urls(urls, exclude_paths)) >= limit:
                break
        urls = filter_audit_urls(urls, exclude_paths)
        if urls:
            return urls[:limit], candidate

    return [], ""


def load_page(url: str) -> Page | None:
    """Fetch and parse one URL. None means it was not HTML and should be skipped."""
    resp = fetch(url)
    if resp.error or not resp.ok:
        return Page(url=url, status=resp.status,
                    fetch_error=resp.error or f"HTTP {resp.status}")
    if "html" not in resp.headers.get("content-type", "text/html"):
        return None
    page = parse_page(url, resp.text())
    page.status = resp.status
    return page


def crawl(
    base: str,
    limit: int,
    sitemap_url: str | None = None,
    exclude_paths: list[str] | None = None,
) -> tuple:
    """Discover and load pages. Returns (pages, discovery_note)."""
    exclude_paths = exclude_paths or []
    home = normalise(base)
    raw_urls, sitemap_source = urls_from_sitemap(
        base, limit, sitemap_url, exclude_paths,
    )
    sitemap_urls = filter_audit_urls(
        [normalise(u) for u in raw_urls if same_origin(u, base)],
        exclude_paths,
    )

    # A sitemap gives every URL upfront, so there is no dependency between
    # fetches and they can all go at once.
    if sitemap_urls:
        targets = list(dict.fromkeys([home] + sitemap_urls))[:limit]
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            pages = [p for p in pool.map(load_page, targets) if p is not None]
        label = sitemap_source.replace(base, "").strip("/") or "sitemap"
        return pages, label

    # Without one, each page has to be parsed before the next batch is known.
    queue, seen, pages = [home], set(), []
    while queue and len(pages) < limit:
        batch, queue = queue[:WORKERS], queue[WORKERS:]
        batch = [u for u in batch if u not in seen]
        seen.update(batch)
        if not batch:
            continue

        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            results = list(pool.map(load_page, batch))

        for url, page in zip(batch, results):
            if page is None:
                continue
            pages.append(page)
            for href in page.links:
                target = normalise(parse.urljoin(url, href))
                if (
                    same_origin(target, base)
                    and not url_excluded(target, exclude_paths)
                    and target not in seen
                    and target not in queue
                ):
                    queue.append(target)

    return pages[:limit], "link crawl"


# --------------------------------------------------------------------------
# Site-level checks
# --------------------------------------------------------------------------


def check_404(base: str) -> list:
    probe = parse.urljoin(base, f"/{secrets.token_hex(8)}-site-check-404-probe")
    resp = fetch(probe)
    findings = []

    if resp.error:
        return [Finding(MEDIUM, "404-unknown", "Could not probe the 404 page",
                        resp.error, probe)]

    if resp.status == 200:
        findings.append(Finding(
            BLOCKER, "404-soft", "No 404 page (unknown paths return 200)",
            "A nonexistent path returned HTTP 200. Crawlers will index unlimited "
            "junk URLs. SPAs need host-level rewrites configured to return a real "
            "404 status.", probe))
        return findings

    if resp.status != 404:
        findings.append(Finding(
            HIGH, "404-wrong-status", f"Unknown path returns HTTP {resp.status}",
            "Expected 404 for a nonexistent path.", probe))

    body = resp.text()
    page = parse_page(probe, body)
    lowered = body.lower()

    if page.body_text_len < 20:
        findings.append(Finding(
            BLOCKER, "404-blank", "404 page is blank",
            f"The 404 response has almost no content ({page.body_text_len} chars). "
            "Visitors hitting a dead link see an empty page.", probe))
    elif any(marker in lowered for marker in RAW_ERROR_MARKERS):
        findings.append(Finding(
            HIGH, "404-unbranded", "404 page is a raw framework or server error",
            "The 404 response is a default error page rather than a designed one. "
            "Add a branded 404 with navigation back into the site.", probe))
    elif not page.links:
        findings.append(Finding(
            HIGH, "404-no-navigation", "404 page has no navigation",
            "The 404 response contains no links, so a visitor who lands on a dead "
            "URL has no route back into the site. Include the header nav or at "
            "minimum a link home.", probe))

    return findings


def check_well_known(base: str, sitemap_url: str | None = None) -> list:
    """Check the files that live at fixed paths."""
    sitemap_target = sitemap_url or parse.urljoin(base, "/sitemap.xml")
    checks = [
        (sitemap_target, HIGH, "sitemap-missing", "Sitemap not reachable",
         "Crawlers must discover every URL by following links, so orphaned pages "
         "are never found."),
        (parse.urljoin(base, "/robots.txt"), MEDIUM, "robots-missing", "No robots.txt",
         "Add one and point it at the sitemap with an absolute URL."),
        (parse.urljoin(base, "/llms.txt"), MEDIUM, "llms-missing", "No llms.txt",
         "No machine-readable summary for LLM crawlers and AI search surfaces. "
         "See llmstxt.org for the format."),
    ]

    urls = [url for url, *_ in checks]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        responses = list(pool.map(fetch, urls))

    findings = []
    for (target, severity, code, title, detail), url, resp in zip(checks, urls, responses):
        if not resp.ok:
            reason = resp.error or f"HTTP {resp.status}"
            findings.append(Finding(severity, code, title, f"{detail} ({reason})", url))
        elif target.endswith("/robots.txt") and "sitemap:" not in resp.text().lower():
            findings.append(Finding(
                MEDIUM, "robots-no-sitemap", "robots.txt does not reference the sitemap",
                "Add a `Sitemap: https://.../sitemap.xml` line.", url))

    return findings


def check_favicon(base: str, home: Page | None) -> list:
    if home is not None and home.has_icon_link:
        return []
    url = parse.urljoin(base, "/favicon.ico")
    resp = fetch(url, method="HEAD")
    if resp.ok:
        return []
    return [Finding(
        HIGH, "favicon-missing", "No favicon",
        "No <link rel=\"icon\"> in the HTML and /favicon.ico is not served. "
        "Browsers fall back to a generic placeholder in tabs and bookmarks.", base)]


def _page_has_wp_assets(pages: list) -> bool:
    for page in pages:
        for src in page.script_srcs:
            lowered = src.lower()
            if "wp-content" in lowered or "wp-includes" in lowered:
                return True
    return False


def check_platform_wordpress(base: str, pages: list, home: Page | None,
                             sitemap_url: str | None = None) -> list:
    """WordPress-specific security and hygiene checks."""
    findings: list = []

    endpoint_checks = [
        ("/readme.html", HIGH, "wp-readme-exposed",
         "WordPress readme.html is publicly accessible",
         "Remove or block readme.html — it confirms WordPress and exposes the version."),
        ("/wp-json/wp/v2/users", MEDIUM, "wp-user-enum",
         "WordPress REST API exposes usernames",
         "Disable user enumeration or require authentication for /wp-json/wp/v2/users."),
        ("/xmlrpc.php", MEDIUM, "wp-xmlrpc-enabled",
         "WordPress XML-RPC is enabled",
         "Disable xmlrpc.php if pingbacks and remote publishing are not required."),
        ("/wp-content/debug.log", BLOCKER, "wp-debug-log-exposed",
         "WordPress debug.log is publicly accessible",
         "Turn off WP_DEBUG_DISPLAY and remove public access to debug.log immediately."),
    ]

    urls = [parse.urljoin(base, path) for path, *_ in endpoint_checks]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        responses = list(pool.map(fetch, urls))

    for (path, severity, code, title, detail), url, resp in zip(
        endpoint_checks, urls, responses
    ):
        if path == "/wp-json/wp/v2/users":
            if resp.ok:
                try:
                    data = json.loads(resp.text())
                    if isinstance(data, list) and data:
                        findings.append(Finding(severity, code, title, detail, url))
                except json.JSONDecodeError:
                    pass
            continue

        if resp.ok and path != "/xmlrpc.php":
            findings.append(Finding(severity, code, title, detail, url))
        elif path == "/xmlrpc.php" and resp.ok:
            findings.append(Finding(severity, code, title, detail, url))

    sitemap_targets = []
    if sitemap_url:
        sitemap_targets.append(sitemap_url)
    sitemap_targets.extend([
        parse.urljoin(base, "/sitemap.xml"),
        parse.urljoin(base, "/sitemap_index.xml"),
    ])
    if not any(fetch(url).ok for url in dict.fromkeys(sitemap_targets)):
        findings.append(Finding(
            MEDIUM, "wp-sitemap-missing",
            "No WordPress sitemap found",
            "Expected a reachable sitemap URL, /sitemap.xml, or Yoast/RankMath "
            "/sitemap_index.xml for crawl coverage.",
            sitemap_targets[0],
        ))

    if not _page_has_wp_assets(pages):
        findings.append(Finding(
            MEDIUM, "wp-fingerprint-missing",
            "Configured as WordPress but no WP assets detected",
            "No wp-content or wp-includes scripts were found. Confirm the platform "
            "setting or check whether the site is cached/minified differently.",
            base,
        ))

    if home is not None:
        home_html = fetch(home.url).text().lower()
        if 'name="generator" content="wordpress' in home_html:
            findings.append(Finding(
                MEDIUM, "wp-generator-meta",
                "WordPress version exposed in meta generator tag",
                "Remove the generator meta tag or use a security plugin to hide version info.",
                home.url,
            ))

    return findings


WEBFLOW_ASSET_MARKERS = (
    "webflow",
    "website-files.com",
    "website-files.cdn",
    "d3e54v103j8qbb.cloudfront.net",
)


def _is_webflow_asset_url(url: str) -> bool:
    lowered = url.lower()
    return any(marker in lowered for marker in WEBFLOW_ASSET_MARKERS)


def _page_has_webflow_assets(pages: list) -> bool:
    for page in pages:
        for src in page.script_srcs:
            if _is_webflow_asset_url(src):
                return True
        if page.fetch_error:
            continue
        html = fetch(page.url).text().lower()
        if "w-webflow" in html or "data-wf-page" in html or "data-wf-site" in html:
            return True
    return False


def check_platform_webflow(base: str, pages: list, home: Page | None) -> list:
    """Webflow-specific publish hygiene checks."""
    findings: list = []

    if not _page_has_webflow_assets(pages):
        findings.append(Finding(
            MEDIUM, "wf-fingerprint-missing",
            "Configured as Webflow but no Webflow assets detected",
            "Expected Webflow CDN assets (website-files.com, webflow.js, or "
            "w-webflow markup). Confirm the platform setting if this is a custom "
            "export or reverse proxy.",
            base,
        ))

    home_url = home.url if home else base
    home_html = fetch(home_url).text()
    lowered = home_html.lower()

    if "made in webflow" in lowered or "webflow-badge" in lowered:
        findings.append(Finding(
            MEDIUM, "wf-badge-visible",
            "Webflow branding badge is visible",
            "Remove the Made in Webflow badge on production sites (Site settings → "
            "General → Webflow branding).",
            home_url,
        ))

    if "webflow.io" in lowered and "webflow.io" not in base.lower():
        findings.append(Finding(
            HIGH, "wf-staging-link",
            "Production page references a webflow.io URL",
            "Published HTML still links to a Webflow subdomain. Update links and "
            "canonicals to the custom domain before launch.",
            home_url,
        ))

    if 'name="generator" content="webflow"' in lowered:
        findings.append(Finding(
            MEDIUM, "wf-generator-meta",
            "Webflow generator meta tag present",
            "Harmless but confirms CMS fingerprint. Remove via custom code if you "
            "want to reduce platform exposure.",
            home_url,
        ))

    assets_resp = fetch(parse.urljoin(base, "/robots.txt"))
    if assets_resp.ok and "webflow.io" in assets_resp.text().lower():
        findings.append(Finding(
            MEDIUM, "wf-robots-staging",
            "robots.txt references webflow.io",
            "Ensure robots.txt on the custom domain does not point crawlers at a "
            "staging Webflow subdomain.",
            parse.urljoin(base, "/robots.txt"),
        ))

    return findings


# --------------------------------------------------------------------------
# Asset checks
# --------------------------------------------------------------------------

SOURCEMAP_RE = re.compile(rb"sourceMappingURL=([^\s*'\"]+)")


def _is_measurable_script_url(url: str) -> bool:
    parsed = parse.urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    if parsed.path.endswith(".map"):
        return False
    return True


def resolve_scripts(pages: list, base: str) -> list:
    """Collect external script URLs referenced in HTML (including CDN bundles)."""
    del base  # kept for call-site compatibility
    seen, scripts = set(), []
    for page in pages:
        for src in page.script_srcs:
            absolute = parse.urljoin(page.url, src)
            if absolute in seen or not _is_measurable_script_url(absolute):
                continue
            seen.add(absolute)
            scripts.append(absolute)
    return scripts


def check_scripts(scripts: list, js_budget_kb: int, sourcemap_samples: int) -> tuple:
    """Measure JS transfer weight and look for exposed source maps."""
    findings = []

    def measure(url: str) -> tuple:
        resp = fetch(url, method="HEAD")
        size = resp.transfer_bytes if resp.ok else 0
        if resp.ok and not size:
            # No content-length (chunked). Fall back to measuring the body.
            size = len(fetch(url).body)
        return url, size

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        sized = list(pool.map(measure, scripts))

    total_bytes = sum(size for _, size in sized)

    if total_bytes:
        total_kb = total_bytes / 1024
        if total_kb > js_budget_kb:
            heaviest = sorted(sized, key=lambda pair: pair[1], reverse=True)[:5]
            detail_lines = [
                f"{size / 1024:.0f} KB  {parse.urlparse(u).path}" for u, size in heaviest
            ]
            findings.append(Finding(
                MEDIUM, "js-oversized",
                f"JS is roughly {total_kb:.0f} KB (budget {js_budget_kb} KB)",
                f"Across {len(sized)} scripts. Heaviest:\n    " +
                "\n    ".join(detail_lines) +
                "\n    Estimated from content-length, which some CDNs report "
                "uncompressed. Use --browser for the true transfer size.",
                ""))

    # Source maps: check the heaviest scripts, where bundlers put the comment.
    def probe_sourcemap(url: str) -> str:
        """Return the URL of a publicly fetchable .map, or '' if none."""
        map_url = ""
        # A range request keeps this cheap: the comment sits at the end of the file.
        tail = fetch(url, extra_headers={"Range": "bytes=-800"}, max_bytes=4096)
        match = SOURCEMAP_RE.search(tail.body) if tail.ok or tail.status == 206 else None
        if match:
            candidate = match.group(1).decode("utf-8", errors="replace")
            if not candidate.startswith("data:"):
                map_url = parse.urljoin(url, candidate)
        if not map_url:
            map_url = url + ".map"
        return map_url if fetch(map_url, method="HEAD").ok else ""

    heaviest = [u for u, _ in sorted(sized, key=lambda pair: pair[1], reverse=True)]
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        exposed = [m for m in pool.map(probe_sourcemap, heaviest[:sourcemap_samples]) if m]

    if exposed:
        # One instance is enough; the fix is a single build setting.
        findings.append(Finding(
            BLOCKER, "sourcemap-exposed", "Source maps served in production",
            "Publicly fetchable .map files expose original source, comments "
            "and internal paths.", exposed[0]))

    return findings, total_bytes


# --------------------------------------------------------------------------
# Page-level checks
# --------------------------------------------------------------------------


def check_page(page: Page, is_home: bool) -> list:
    findings = []
    url = page.url

    if page.fetch_error:
        return [Finding(BLOCKER, "page-unreachable", "Page could not be fetched",
                        page.fetch_error, url)]

    if page.empty_mount or page.body_text_len < MIN_BODY_TEXT:
        reason = ("the mount element is empty in the served HTML"
                  if page.empty_mount
                  else f"only {page.body_text_len} chars of body text in the served HTML")
        findings.append(Finding(
            BLOCKER, "empty-source", "Empty view-source (client-rendered shell)",
            f"View-source shows no meaningful content: {reason}. Crawlers that do "
            "not execute JavaScript see an empty page. Re-run with --browser to "
            "confirm the content arrives after hydration.", url))

    if not page.title:
        findings.append(Finding(BLOCKER, "title-missing", "No page title", "", url))
    elif page.title.strip().lower() in DEFAULT_TITLES:
        findings.append(Finding(
            BLOCKER, "title-default", "Default framework title still in place",
            f"Title is {page.title!r}. This shows in tabs, search results and "
            "every shared link.", url))

    if not page.description:
        findings.append(Finding(
            HIGH, "description-missing", "No meta description",
            "Search engines will scrape an arbitrary snippet from the body.", url))

    if not page.og_image:
        findings.append(Finding(
            HIGH, "og-image-missing", "No og:image",
            "Links shared to Slack, LinkedIn, WhatsApp and iMessage render as "
            "bare text. Use an absolute URL, 1200x630.", url))

    if page.h1_count == 0:
        findings.append(Finding(
            HIGH, "h1-missing", "No h1 tag",
            "Costs both search ranking and screen-reader navigation. Use an "
            "sr-only h1 if the design has no visible heading.", url))
    elif page.h1_count > 1:
        findings.append(Finding(
            MEDIUM, "h1-multiple", f"{page.h1_count} h1 tags on one page",
            "Found: " + "; ".join(repr(t) for t in page.h1_texts[:4]) +
            ". Keep one h1 and demote the rest to h2.", url))

    if not page.canonical:
        findings.append(Finding(
            MEDIUM, "canonical-missing", "No canonical tag",
            "Trailing-slash, ?utm_source and www variants all compete as separate "
            "URLs.", url))
    elif not page.canonical.startswith(("http://", "https://")):
        findings.append(Finding(
            MEDIUM, "canonical-relative", "Canonical tag is relative",
            f"Canonical is {page.canonical!r}. It must be an absolute URL.", url))

    if not page.lang:
        findings.append(Finding(
            MEDIUM, "lang-missing", "No lang attribute on <html>",
            "Screen readers guess pronunciation and browser translation misfires.",
            url))

    if not page.jsonld_blocks:
        findings.append(Finding(
            MEDIUM, "structured-data-missing", "No structured data (JSON-LD)",
            "No rich results. Add Organization or LocalBusiness on the homepage, "
            "BreadcrumbList on nested pages, FAQPage on FAQ sections."
            if is_home else
            "No JSON-LD on this page. BreadcrumbList suits nested pages.", url))
    elif page.jsonld_invalid:
        findings.append(Finding(
            HIGH, "structured-data-invalid",
            f"{page.jsonld_invalid} JSON-LD block(s) contain invalid JSON",
            "Malformed structured data is ignored entirely. Validate at "
            "validator.schema.org.", url))

    if page.imgs_missing_alt:
        shown = ", ".join(page.imgs_missing_alt[:3])
        more = f" (+{len(page.imgs_missing_alt) - 3} more)" if len(page.imgs_missing_alt) > 3 else ""
        findings.append(Finding(
            HIGH, "alt-missing",
            f"{len(page.imgs_missing_alt)} of {page.img_total} images have no alt attribute",
            f"Missing on: {shown}{more}. Decorative images need alt=\"\" (empty, "
            "not absent).", url))

    return findings


def check_duplicate_titles(pages: list) -> list:
    by_title: dict = {}
    for page in pages:
        if page.title and not page.fetch_error:
            by_title.setdefault(page.title, []).append(page.url)

    findings = []
    for title, urls in by_title.items():
        if len(urls) > 1:
            findings.append(Finding(
                HIGH, "title-duplicate", f"{len(urls)} pages share the title {title!r}",
                "Search engines cannot tell these pages apart:\n    " +
                "\n    ".join(urls[:6]), ""))
    return findings


SKIP_LINK_PREFIXES = ("mailto:", "tel:", "javascript:", "data:", "blob:")
SKIP_LINK_SCHEMES = ("http", "https")


def is_checkable_link(href: str) -> bool:
    href = (href or "").strip()
    if not href or href.startswith("#"):
        return False
    lowered = href.lower()
    if lowered.startswith(SKIP_LINK_PREFIXES):
        return False
    return True


def resolve_link(source_url: str, href: str) -> str:
    return normalise(parse.urljoin(source_url, href))


def probe_link(url: str) -> tuple:
    """Return (url, status, error, ok)."""
    resp = fetch(url, method="HEAD")
    if resp.error or resp.status in (405, 501):
        resp = fetch(url, method="GET", max_bytes=8192)
    if resp.error:
        return url, 0, resp.error, False
    if resp.status >= 400:
        return url, resp.status, "", False
    return url, resp.status, "", True


def check_broken_links(pages: list, base: str, max_links: int = 150) -> tuple:
    """Check links discovered on crawled pages for broken targets."""
    link_sources: dict = {}

    for page in pages:
        if page.fetch_error:
            continue
        seen_on_page: set = set()
        for href in page.links:
            if not is_checkable_link(href):
                continue
            target = resolve_link(page.url, href)
            parsed = parse.urlparse(target)
            if parsed.scheme not in SKIP_LINK_SCHEMES:
                continue
            key = (page.url, target)
            if key in seen_on_page:
                continue
            seen_on_page.add(key)
            link_sources.setdefault(target, []).append((page.url, href))

    if not link_sources:
        return [], {"links_checked": 0, "broken_links": 0, "pages_with_broken_links": 0}

    internal = [url for url in link_sources if same_origin(url, base)]
    external = [url for url in link_sources if not same_origin(url, base)]
    to_check = (internal + external)[:max_links]

    emit_progress(
        phase="links",
        current=0,
        total=len(to_check),
        message=f"Checking {len(to_check)} links found on scanned pages",
    )

    findings: list = []
    broken_targets: dict = {}

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        results = list(pool.map(probe_link, to_check))

    for index, (url, status, error, ok) in enumerate(results, start=1):
        if index == 1 or index % 10 == 0 or index == len(results):
            emit_progress(
                phase="links",
                current=index,
                total=len(results),
                currentUrl=url,
                message=f"Checking links {index} of {len(results)}",
            )
        if ok or status != 404:
            continue
        broken_targets[url] = status

    pages_with_issues: set = set()
    for target, status in broken_targets.items():
        sources = link_sources.get(target, [])
        severity = HIGH
        reason = f"HTTP {status}"
        for source_url, href in sources:
            pages_with_issues.add(source_url)
            findings.append(Finding(
                severity,
                "link-broken",
                f"Broken link ({reason})",
                f"Link text/target {href!r} points to {target}", source_url))

    meta = {
        "links_checked": len(to_check),
        "broken_links": len(findings),
        "pages_with_broken_links": len(pages_with_issues),
    }
    return findings, meta


# --------------------------------------------------------------------------
# Browser mode
# --------------------------------------------------------------------------


def _browser_page_label(url: str) -> str:
    parsed = parse.urlparse(url)
    path = parsed.path or "/"
    if path != "/":
        return path
    return parsed.netloc or url


def _ignorable_failed_request(entry: str) -> bool:
    """Telemetry that often fails in headless audits but is not a site defect."""
    lower = entry.lower()
    url_part = lower.split(" ", 1)[-1] if " " in lower else lower
    if "analytics.google.com" in url_part:
        return True
    if "google.com/measurement/" in url_part:
        return True
    if "/g/collect?" in url_part and "google" in url_part:
        return True
    if "region1.google-analytics.com" in url_part:
        return True
    return False


def check_browser(base: str, pages: list, js_budget_kb: int, max_pages: int) -> tuple:
    """Console errors and true transfer sizes via Playwright.

    Returns (findings, note, browser_js_kb, checked_urls). Degrades when Playwright is absent.
    """
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return [], ("Playwright not installed, so console errors and true transfer "
                    "sizes were not checked. Install with:\n"
                    "    pip install playwright && playwright install chromium"), 0.0, []

    targets = [p.url for p in pages if not p.fetch_error][:max_pages] or [base]
    findings: list = []
    browser_js_kb = 0.0

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for url in targets:
                context = browser.new_context(user_agent=USER_AGENT)
                page = context.new_page()

                console_errors: list = []
                failed_requests: list = []
                js_bytes = {"total": 0}
                counted_scripts: set[str] = set()

                page.on("console", lambda msg: (
                    console_errors.append(msg.text[:200])
                    if msg.type == "error" else None
                ))
                page.on("pageerror", lambda exc: console_errors.append(str(exc)[:200]))
                page.on("requestfailed", lambda req: failed_requests.append(
                    f"{req.resource_type} {req.url[:120]}"))

                def on_response(resp) -> None:
                    try:
                        if resp.request.resource_type != "script":
                            return
                        script_url = resp.url
                        if script_url in counted_scripts:
                            return
                        counted_scripts.add(script_url)
                        length = resp.headers.get("content-length")
                        if length and length.isdigit():
                            js_bytes["total"] += int(length)
                        else:
                            js_bytes["total"] += len(resp.body())
                    except Exception:
                        pass

                page.on("response", on_response)

                load_failed = False
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=45_000)
                    page.wait_for_timeout(2_000)
                except Exception as exc:
                    load_failed = True
                    findings.append(Finding(
                        MEDIUM, "browser-load-failed",
                        "Page did not finish loading in the browser",
                        f"{type(exc).__name__}: {exc}. Console and JS transfer checks "
                        "were skipped for this URL.", url))

                rendered_text = ""
                try:
                    rendered_text = page.inner_text("body")
                except Exception:
                    pass

                total_kb = js_bytes["total"] / 1024
                browser_js_kb = max(browser_js_kb, total_kb)

                if not load_failed:
                    if console_errors:
                        unique = list(dict.fromkeys(console_errors))
                        page_label = _browser_page_label(url)
                        findings.append(Finding(
                            HIGH, "console-errors",
                            f"{len(unique)} console error(s) on {page_label}",
                            "\n    ".join(unique[:8]), url))

                    if failed_requests:
                        unique = list(dict.fromkeys(failed_requests))
                        actionable = [
                            item for item in unique
                            if not _ignorable_failed_request(item)
                        ]
                        if actionable:
                            detail_lines = actionable[:8]
                            if any(
                                "listgrowthundefined" in line.lower()
                                or "undefined.ctctcdn" in line.lower()
                                for line in actionable
                            ):
                                detail_lines = [
                                    "Constant Contact signup URL looks misconfigured "
                                    "(list ID is undefined — check the embed / GTM tag).",
                                    *detail_lines,
                                ]
                            findings.append(Finding(
                                HIGH, "requests-failed",
                                f"{len(actionable)} request(s) failed on "
                                f"{_browser_page_label(url)}",
                                "\n    ".join(detail_lines), url))

                    hydration = [e for e in console_errors
                                 if "hydrat" in e.lower() or "did not match" in e.lower()]
                    if hydration:
                        findings.append(Finding(
                            HIGH, "hydration-mismatch", "Hydration mismatch",
                            "React discarded the server HTML and re-rendered on the "
                            "client, which forfeits the SSR benefit entirely.", url))

                    if total_kb > js_budget_kb:
                        findings.append(Finding(
                            MEDIUM, "js-oversized-actual",
                            f"{total_kb:.0f} KB of JS actually transferred "
                            f"(budget {js_budget_kb} KB)",
                            "Measured in the browser, so this supersedes the static "
                            "estimate.", url))

                    static_page = next((p for p in pages if p.url == url), None)
                    if static_page and (static_page.empty_mount or
                                        static_page.body_text_len < MIN_BODY_TEXT):
                        if len(rendered_text.strip()) > MIN_BODY_TEXT:
                            findings.append(Finding(
                                MEDIUM, "csr-only-content",
                                "Content renders only after JavaScript executes",
                                f"The browser rendered {len(rendered_text.strip())} chars "
                                "that are absent from view-source. Fine for authenticated "
                                "app routes; a problem for pages that need to rank.", url))

                context.close()
            browser.close()
    except Exception as exc:
        return findings, f"Browser checks stopped early: {type(exc).__name__}: {exc}", browser_js_kb, targets

    return findings, "", browser_js_kb, targets


# --------------------------------------------------------------------------
# Reporting
# --------------------------------------------------------------------------

LABELS = {BLOCKER: "BLOCKER", HIGH: "HIGH", MEDIUM: "MEDIUM"}


def render_text(base: str, findings: list, meta: dict) -> str:
    out = [
        "=" * 72,
        f"  Web launch audit: {base}",
        "=" * 72,
        "",
        f"Pages checked   {meta['pages_checked']} (discovered via {meta['discovery']})",
        f"Scripts checked {meta['scripts_checked']}",
        f"Static JS       {meta['js_kb']:.0f} KB",
        f"Browser mode    {'on' if meta['browser'] else 'off'}",
        "",
    ]

    counts = {sev: sum(1 for f in findings if f.severity == sev) for sev in SEVERITY_ORDER}
    out.append(f"Findings: {counts[BLOCKER]} blocker, {counts[HIGH]} high, "
               f"{counts[MEDIUM]} medium")
    out.append("")

    if not findings:
        out.append("No issues found. Note that CTA placement, copy quality and")
        out.append("review authenticity still need human review.")
        return "\n".join(out)

    for sev in SEVERITY_ORDER:
        group = [f for f in findings if f.severity == sev]
        if not group:
            continue
        out.append("-" * 72)
        out.append(f"  {LABELS[sev]}  ({len(group)})")
        out.append("-" * 72)
        for finding in group:
            out.append(f"\n  {finding.title}")
            if finding.url:
                out.append(f"    at {finding.url}")
            if finding.detail:
                for line in finding.detail.split("\n"):
                    out.append(f"    {line}")
        out.append("")

    if meta.get("notes"):
        out.append("-" * 72)
        out.append("  NOTES")
        out.append("-" * 72)
        for note in meta["notes"]:
            out.append(f"\n  {note}")
        out.append("")

    if counts[BLOCKER]:
        out.append(f"Do not launch: {counts[BLOCKER]} blocker(s) outstanding.")

    return "\n".join(out)


def render_json(base: str, findings: list, meta: dict) -> str:
    return json.dumps({
        "target": base,
        "summary": {
            sev: sum(1 for f in findings if f.severity == sev) for sev in SEVERITY_ORDER
        },
        "meta": meta,
        "findings": [
            {
                "severity": f.severity,
                "code": f.code,
                "title": f.title,
                "detail": f.detail,
                "url": f.url,
            }
            for f in findings
        ],
    }, indent=2)


# --------------------------------------------------------------------------
# Progress events (stderr NDJSON for the Node worker)
# --------------------------------------------------------------------------


def emit_progress(**payload) -> None:
    print(json.dumps({"type": "progress", **payload}), file=sys.stderr, flush=True)


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------


def main(argv: list | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Pre-launch audit for websites and web apps.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument("url", help="Base URL of the site to audit")
    parser.add_argument("--max-pages", type=int, default=15,
                        help="Maximum pages to check (default: 15)")
    parser.add_argument("--js-budget", type=int, default=300, metavar="KB",
                        help="JS transfer budget in KB (default: 300)")
    parser.add_argument("--browser", action="store_true",
                        help="Add console error and true transfer size checks "
                             "via Playwright")
    parser.add_argument("--browser-pages", type=int, default=3,
                        help="Pages to load in browser mode (default: 3)")
    parser.add_argument("--sourcemap-samples", type=int, default=3,
                        help="Scripts to probe for source maps (default: 3)")
    parser.add_argument("--json", action="store_true", dest="as_json",
                        help="Emit JSON instead of a text report")
    parser.add_argument("--platform", choices=("wordpress", "webflow", "generic"),
                        default="generic",
                        help="Tailor checks to the site platform (default: generic)")
    parser.add_argument("--sitemap-url", default="",
                        help="Custom sitemap URL for page discovery and validation")
    parser.add_argument("--max-links", type=int, default=150,
                        help="Maximum unique links to verify across scanned pages (default: 150)")
    parser.add_argument(
        "--exclude-paths",
        default="",
        help="Comma-separated path prefixes to skip during crawl (e.g. /blog,/news)",
    )
    args = parser.parse_args(argv)
    configured_sitemap = args.sitemap_url.strip() or None
    exclude_paths = parse_exclude_paths(args.exclude_paths)

    base = args.url if "://" in args.url else f"https://{args.url}"
    notes: list = []

    if base.startswith("http://"):
        https_base = "https://" + base[len("http://"):]
        https_probe = fetch(https_base, method="HEAD")
        if https_probe.error:
            https_probe = fetch(https_base)
        if not https_probe.error:
            notes.append(
                f"Auditing via HTTPS ({https_base}) because the configured URL uses HTTP."
            )
            base = https_base

    probe = fetch(base, method="HEAD")
    if probe.error:
        probe = fetch(base)
    if probe.error:
        print(f"Cannot reach {base}: {probe.error}", file=sys.stderr)
        return 2

    emit_progress(phase="discovering", message="Discovering pages via sitemap or link crawl")
    pages, discovery = crawl(base, args.max_pages, configured_sitemap, exclude_paths)
    if not pages:
        print(f"No HTML pages found at {base}", file=sys.stderr)
        return 2

    emit_progress(
        phase="checking",
        current=0,
        total=len(pages),
        message=f"Found {len(pages)} pages via {discovery}",
    )

    findings: list = []
    home_url = normalise(base)
    for index, page in enumerate(pages, start=1):
        emit_progress(
            phase="checking",
            current=index,
            total=len(pages),
            currentUrl=page.url,
            message=f"Checking page {index} of {len(pages)}",
        )
        findings.extend(check_page(page, is_home=normalise(page.url) == home_url))

    findings.extend(check_duplicate_titles(pages))

    emit_progress(phase="links", message="Checking links on scanned pages for broken targets")
    link_findings, link_meta = check_broken_links(pages, base, max_links=args.max_links)
    findings.extend(link_findings)

    findings.extend(check_404(base))
    findings.extend(check_well_known(base, configured_sitemap))

    home = next((p for p in pages if normalise(p.url) == home_url), pages[0])
    findings.extend(check_favicon(base, home))

    if args.platform == "wordpress":
        emit_progress(phase="checking", message="Running WordPress-specific checks")
        findings.extend(check_platform_wordpress(base, pages, home, configured_sitemap))
    elif args.platform == "webflow":
        emit_progress(phase="checking", message="Running Webflow-specific checks")
        findings.extend(check_platform_webflow(base, pages, home))

    scripts = resolve_scripts(pages, base)
    emit_progress(
        phase="scripts",
        message=f"Checking {len(scripts)} JavaScript bundles",
    )
    script_findings, js_bytes = check_scripts(scripts, args.js_budget,
                                              args.sourcemap_samples)
    findings.extend(script_findings)

    browser_js_kb = 0.0
    browser_pages_checked: list[str] = []
    if args.browser:
        emit_progress(phase="browser", message="Running browser checks")
        browser_findings, note, browser_js_kb, browser_pages_checked = check_browser(
            base, pages, args.js_budget, args.browser_pages,
        )
        findings.extend(browser_findings)
        if note:
            notes.append(note)
    else:
        notes.append("Console errors and true transfer sizes were not checked. "
                     "Re-run with --browser.")

    static_js_kb = js_bytes / 1024
    effective_js_kb = max(static_js_kb, browser_js_kb) if args.browser else static_js_kb

    rank = {sev: i for i, sev in enumerate(SEVERITY_ORDER)}
    findings.sort(key=lambda f: (rank[f.severity], f.code, f.url))

    meta = {
        "pages_checked": len(pages),
        "discovery": discovery,
        "scripts_checked": len(scripts),
        "js_kb": effective_js_kb,
        "js_kb_static": static_js_kb,
        "js_kb_browser": browser_js_kb if args.browser else 0.0,
        "browser": args.browser,
        "browser_pages_checked": browser_pages_checked,
        "platform": args.platform,
        "sitemap_url": configured_sitemap,
        "audit_exclude_paths": exclude_paths,
        "links_checked": link_meta["links_checked"],
        "broken_links": link_meta["broken_links"],
        "pages_with_broken_links": link_meta["pages_with_broken_links"],
        "notes": notes,
    }

    print(render_json(base, findings, meta) if args.as_json
          else render_text(base, findings, meta))

    return 1 if any(f.severity == BLOCKER for f in findings) else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
