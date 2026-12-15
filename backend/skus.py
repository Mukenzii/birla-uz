"""Order SKU -> product variant for Uzum cards with several SKUs.

Uzum's order rows name a variant by the seller's full code plus the variant ("FALAQ1-JOSIMALUMRON-Fotiman"),
while the product list keeps only the variant part ("Fotiman"). Orders that could not be matched are stored as
"<store>:unmapped:<productId>:<order skuTitle>". `match` links them to the product SKU with the same store and
card whose variant is that code or its last "-" part; one-SKU cards match on the card alone. Stored data is not
rewritten: loaders call `remap` on the rows they read.
"""
from collections import defaultdict


def index(products):
    """(store, product id) -> [(product sku, variant)] for every product with a card id."""
    out = defaultdict(list)
    for p in products:
        if p.get("sku") and p.get("product_id") is not None:
            out[(str(p.get("store_id") or ""), str(p["product_id"]))].append((p["sku"], str(p.get("variant") or "")))
    return out


def variant_of(code, candidates):
    """The one product SKU among `candidates` [(sku, variant)] that an order code names, or None."""
    if len(candidates) == 1:
        return candidates[0][0]
    code = (code or "").strip().lower()
    hits = {sku for sku, v in candidates if v and (code == v.lower() or code.endswith("-" + v.lower()))}
    return next(iter(hits)) if len(hits) == 1 else None


def match(sku, idx):
    """Product SKU for an `unmapped` order SKU, or None when it is not one or stays ambiguous."""
    parts = str(sku or "").split(":", 3)
    if len(parts) != 4 or parts[1] != "unmapped":
        return None
    store, product_id, code = parts[0], parts[2], parts[3]
    return variant_of(code, idx.get((store, product_id), []))


def remap(orders, products):
    """Point unmatched order rows at their product variant, in place. Returns the orders."""
    idx = index(products)
    for o in orders:
        hit = match(o.get("sku"), idx)
        if hit:
            o["sku"] = hit
    return orders
