"""Export every Mermaid source (.mmd) under docs/diagrams to an SVG next to it.

Usage (from the repository root, Node.js required):
    python docs/diagrams/export_svg.py            # all diagrams
    python docs/diagrams/export_svg.py sequence   # only paths that contain "sequence"

It runs mermaid-cli (npx @mermaid-js/mermaid-cli@11). Sequence diagrams are first
regenerated from docs/diagrams/sequence/src/diagrams.py, so edit that file, not the
sequence .mmd files.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SEQ_SRC = HERE / "sequence" / "src"


def main() -> int:
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    subprocess.run([sys.executable, "diagrams.py", ".."], cwd=SEQ_SRC, check=True,
                   stdout=subprocess.DEVNULL)
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npx:
        print("npx not found: install Node.js first")
        return 1
    sources = sorted(p for p in HERE.rglob("*.mmd") if only in p.as_posix())
    for src in sources:
        out = src.with_suffix(".svg")
        print(f"{src.relative_to(HERE)} -> {out.name}")
        subprocess.run([npx, "-y", "@mermaid-js/mermaid-cli@11", "-i", str(src), "-o", str(out),
                        "-b", "white", "--quiet"], check=True)
    print(f"{len(sources)} diagrams exported")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
