"""Uzum product image URLs.

The seller API returns some previews as a bare image id ("https://images.uzum.uz/d9umb8q1146g73i668rg"), which
the image server answers with 404; it serves the picture only with a size suffix such as /t_product_240_high.jpg.
"""
from urllib.parse import urlsplit

THUMB = "t_product_240_high.jpg"


def thumb(url):
    """A loadable thumbnail URL for an Uzum image; other URLs and empty values pass through unchanged."""
    if not url or not isinstance(url, str):
        return url or None
    parts = urlsplit(url)
    if parts.netloc == "images.uzum.uz" and parts.path.strip("/") and "/" not in parts.path.strip("/"):
        return url.rstrip("/") + "/" + THUMB
    return url
