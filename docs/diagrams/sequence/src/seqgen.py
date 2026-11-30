"""Tiny sequence-diagram generator: one spec -> Mermaid source (.mmd).

The SVG next to each .mmd is exported with mermaid-cli (see ../../export_svg.py).

Spec steps:
  ("msg", a, b, text)          solid arrow (request)
  ("ret", a, b, text)          dashed arrow (response)
  ("self", a, text)            self call
  ("alt"|"opt"|"loop", cond)   open a frame
  ("else", cond)               else branch of the current frame
  ("end",)                     close the frame
  ("div", text)                section divider (a note across every participant)
  ("note", text)               note spanning every participant

Participants: (id, label, kind) with kind "actor", "participant" or "database".
"""

from __future__ import annotations

from pathlib import Path


def text(value: str) -> str:
    """Escape a label for a Mermaid sequence diagram.

    - ';' ends a statement in Mermaid, so it is written as the entity #59;
    - '#' would start an entity, so it is written as #35;
    - '<' and '>' are written as entities, then a newline becomes <br/>.
    """
    value = value.replace("#", "#35;").replace(";", "#59;")
    value = value.replace("<", "#lt;").replace(">", "#gt;")
    return value.replace("\n", "<br/>")


def participant(pid: str, label: str, kind: str) -> str:
    if kind == "actor":
        return f"    actor {pid} as {text(label)}"
    if kind == "database":
        alias = text(label).replace('"', "'")
        return f'    participant {pid}@{{ "type" : "database", "alias" : "{alias}" }}'
    return f"    participant {pid} as {text(label)}"


def to_mermaid(title: str, parts, steps) -> str:
    out = ["---", f"title: {title}", "---", "sequenceDiagram", "    autonumber"]
    out += [participant(*p) for p in parts]
    first, last = parts[0][0], parts[-1][0]
    depth = 1
    for st in steps:
        kind = st[0]
        pad = "    " * depth
        if kind == "msg":
            out.append(f"{pad}{st[1]}->>{st[2]}: {text(st[3])}")
        elif kind == "ret":
            out.append(f"{pad}{st[1]}-->>{st[2]}: {text(st[3])}")
        elif kind == "self":
            out.append(f"{pad}{st[1]}->>{st[1]}: {text(st[2])}")
        elif kind in ("alt", "opt", "loop"):
            out.append(f"{pad}{kind} {text(st[1])}")
            depth += 1
        elif kind == "else":
            out.append(f"{'    ' * (depth - 1)}else {text(st[1])}")
        elif kind == "end":
            depth -= 1
            out.append(f"{'    ' * depth}end")
        elif kind == "div":
            out.append(f"{pad}Note over {first},{last}: ━━ {text(st[1])} ━━")
        elif kind == "note":
            out.append(f"{pad}Note over {first},{last}: {text(st[1])}")
    return "\n".join(out) + "\n"


def render(out_dir: Path, name: str, title: str, parts, steps) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    depth = 0
    for st in steps:
        depth += st[0] in ("alt", "opt", "loop")
        depth -= st[0] == "end"
        assert depth >= 0, f"{name}: 'end' without frame"
    assert depth == 0, f"{name}: unclosed frame"
    (out_dir / f"{name}.mmd").write_text(to_mermaid(title, parts, steps), encoding="utf-8", newline="\n")
