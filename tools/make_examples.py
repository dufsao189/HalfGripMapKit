#!/usr/bin/env python3
"""Writes the example maps: editor/examples/<name>.json (the editor's Examples menu) and examples/<Folder>/ (ready-to-install map
mods, for trying MapKit in the game without the editor).

    python3 tools/make_examples.py
"""
import json
import math
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


# Every example drops its cars from 1.5 m above their slots, so none start inside a raised or banked road.
GRID = {"layout": "staggered", "bots": 5, "behind": 10, "gap": 12, "lift": 1.5, "playerAt": "back"}

def node(x, y, z, w=12, bank=0, l="kerb", r="kerb"):
    return {"p": [round(x, 2), round(y, 2), round(z, 2)], "w": w, "bank": bank, "l": l, "r": r}


def prop(kind, x, y, z, yaw=0, s=None, color=None, **kw):
    o = {"type": kind, "name": "", "p": [round(x, 2), round(y, 2), round(z, 2)], "rot": [0, round(yaw, 1), 0]}
    if s:
        o["s"] = s
    if color:
        o["color"] = color
    o.update(kw)
    return o


def canyon():
    rng = random.Random(3)
    nodes = []
    n = 18
    for i in range(n):
        t = 2 * math.pi * i / n
        r = 380 + 120 * math.sin(3 * t) + rng.uniform(-30, 30)
        x, z = r * math.cos(t), r * math.sin(t) * 0.75
        y = 18 * math.sin(2 * t) + 18
        nodes.append(node(x, y, z, 12, 0, "wall", "wall"))
    # Bank each node into its bend.
    for i in range(n):
        a, b, c = nodes[i - 1]["p"], nodes[i]["p"], nodes[(i + 1) % n]["p"]
        turn = (b[0] - a[0]) * (c[2] - b[2]) - (b[2] - a[2]) * (c[0] - b[0])
        nodes[i]["bank"] = max(-14, min(14, round(-turn / 900)))
    objects = []
    for i in range(160):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.choice([rng.uniform(150, 230), rng.uniform(580, 720)])
        objects.append(prop("rock", r * math.cos(a), rng.uniform(-2, 10), r * math.sin(a) * 0.75, rng.uniform(0, 360), [rng.uniform(14, 40), rng.uniform(10, 45), rng.uniform(14, 40)], "#9a6b4a", seed=rng.randint(1, 99999)))
    objects.append(prop("cylinder", 0, 0, 0, 0, [6, 60, 6], "#b08060", name="Spinner Tower"))
    objects.append(prop("box", 0, 60, 0, 0, [40, 2, 4], "#e8b030", unlit=True, name="Spinner Blade", solid=False))
    return {
        "format": 1, "name": "Canyon Run", "author": "MapKit examples",
        "environment": {"weather": "ash", "fog": {"on": True, "color": "#b98a64", "start": 60, "end": 1100}, "ground": {"color": "#a0704c"},
                        "light": {"keepHost": False, "sun": "#ffd2a0", "sunIntensity": 1.1, "ambient": "#a08070"}},
        "track": {"closed": True, "start": 30, "nodes": nodes, "grid": GRID, "colors": {"wall": "#8a5a3c"}},
        "ai": {"margin": 3.5, "spacing": 14, "heightWeight": 3, "zones": []},
        "objects": objects,
        "custom": {"spinSpeed": 30},
    }


# editor/examples/figure-eight.json and jump-park.json are not generated: they are the published maps Figure Eight and Jump Park
# (github.com/dufsao189/HalfGripFigureEight, HalfGripJumpPark), made in the editor. The editor opens Figure Eight on a first visit.
# examples/CanyonRun/src/Custom.cs (the script that spins its "Spinner" objects) is the editor's template
# (editor/js/template.js) for id mapkit_canyon, kept in git: this script does not write it.
EXAMPLES = [("canyon", "CanyonRun", "mapkit_canyon", canyon)]


def main():
    os.makedirs(os.path.join(ROOT, "editor", "examples"), exist_ok=True)
    for name, folder, mod_id, make in EXAMPLES:
        m = make()
        m["icon"] = ""
        text = json.dumps(m, indent=1)
        with open(os.path.join(ROOT, "editor", "examples", name + ".json"), "w") as f:
            f.write(text + "\n")
        out = os.path.join(ROOT, "examples", folder)
        os.makedirs(out, exist_ok=True)
        with open(os.path.join(out, "map.json"), "w") as f:
            f.write(text + "\n")
        with open(os.path.join(out, "mod.json"), "w") as f:
            json.dump({"id": mod_id, "name": m["name"] + " (MapKit example)", "version": "1.0.0", "author": "dufsao189",
                       "description": "An example map for Half Grip MapKit.", "requires": ["mapkit"], "gameVersion": "0.419", "tools": "1.0.6"}, f, indent=2)
            f.write("\n")
        print("wrote", name, len(m["track"]["nodes"]), "nodes", len(m["objects"]), "objects")


if __name__ == "__main__":
    main()
