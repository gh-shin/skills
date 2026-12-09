#!/usr/bin/env python3
"""Compare a source article (markdown/text) with its translated HTML.

Usage: python3 check.py SOURCE.md OUTPUT.html
Prints heading counts, image counts, and numbers present in the source but
missing from the HTML. Exit code 1 when counts differ or numbers are missing.
"""
import html
import re
import sys

NUM = re.compile(r"\d+(?:[.,]\d+)*")
IMG = re.compile(r"https?://[^\s\"')\]]+\.(?:jpg|jpeg|png|gif|webp)|https?://pbs\.twimg\.com/media/[A-Za-z0-9_-]+")


def numbers(text):
    # URLs carry ids and dates that are not article content
    text = re.sub(r"https?://\S+", " ", text)
    return {n.replace(",", "") for n in NUM.findall(text)}


def images(text):
    # same picture may appear with different query strings or extensions
    return {re.sub(r"[?.].*$", "", u.split("/")[-1]) for u in IMG.findall(text)}


def main(src_path, out_path):
    src = open(src_path, encoding="utf-8").read()
    out = open(out_path, encoding="utf-8").read()
    body = re.search(r"<body.*</body>", out, re.S)
    out_text = html.unescape(re.sub(r"<[^>]+>", " ", body.group(0) if body else out))

    rows = [
        ("h2", len(re.findall(r"^## ", src, re.M)), len(re.findall(r"<h2[\s>]", out))),
        ("h3", len(re.findall(r"^### ", src, re.M)), len(re.findall(r"<h3[\s>]", out))),
        ("images", len(images(src)), len(images(out))),
    ]
    ok = True
    for name, a, b in rows:
        mark = "OK" if a == b else "DIFF"
        ok &= a == b
        print(f"{name:7} source={a:<4} output={b:<4} {mark}")

    missing = sorted(numbers(src) - numbers(out_text), key=lambda s: (len(s), s))
    print(f"missing numbers ({len(missing)}): {' '.join(missing) or '-'}")
    return 0 if ok and not missing else 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(*sys.argv[1:]))
