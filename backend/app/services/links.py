"""Wishlist links: up to three plain http(s) links to gift ideas.

Nothing is fetched from the links (no scraping, no third-party preview service): the page shows a
simple card built from the address itself. Validation keeps out anything that is not an ordinary
web address, so a link can never run script or point at the employee's own network.
"""

import ipaddress
from urllib.parse import urlsplit, urlunsplit

MAX_LINKS = 3
MAX_LEN = 500


class LinkError(ValueError):
    pass


def _is_private_host(host: str) -> bool:
    if host in ("localhost",) or host.endswith((".local", ".localhost", ".internal")):
        return True
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast


def clean_link(raw: str) -> str:
    v = (raw or "").strip()
    if not v:
        raise LinkError("Empty link.")
    if len(v) > MAX_LEN:
        raise LinkError("That link is too long.")
    if "://" not in v:
        v = "https://" + v  # people paste "amazon.in/..." without the scheme
    parts = urlsplit(v)
    if parts.scheme.lower() not in ("http", "https"):
        raise LinkError("Only web links (http or https) can be added.")
    host = (parts.hostname or "").lower()
    if not host or "." not in host or parts.username or parts.password:
        raise LinkError("That does not look like a web address.")
    if any(c.isspace() or ord(c) < 32 for c in v):
        raise LinkError("That does not look like a web address.")
    if _is_private_host(host):
        raise LinkError("Links to internal addresses are not allowed.")
    netloc = host + (f":{parts.port}" if parts.port else "")
    return urlunsplit((parts.scheme.lower(), netloc, parts.path, parts.query, parts.fragment))


def clean_links(raw: list[str] | None) -> list[str] | None:
    """Validated, de-duplicated links, or None when there are none. Raises LinkError with a message for people."""
    if not raw:
        return None
    out: list[str] = []
    for r in raw:
        if not (r or "").strip():
            continue
        link = clean_link(r)
        if link not in out:
            out.append(link)
    if len(out) > MAX_LINKS:
        raise LinkError(f"Add at most {MAX_LINKS} links.")
    return out or None
