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


def figure_eight():
    # Gerono's lemniscate: the two lobes cross at the middle, one branch 12 m over the other.
    nodes = []
    n = 24
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 330 * math.cos(t)
        z = 380 * math.sin(t) * math.cos(t)
        y = 13 * (1 + math.sin(t)) / 2
        edge = "kerb+barrier" if y > 5 else "kerb"
        nodes.append(node(x, y, z, 11, 0, edge, edge))
    rng = random.Random(8)
    objects = []
    for i in range(70):
        a = rng.uniform(0, 2 * math.pi)
        r = rng.uniform(470, 650)
        objects.append(prop("tree", r * math.cos(a), 0, r * math.sin(a) * 0.8, rng.uniform(0, 360), [rng.uniform(7, 12), rng.uniform(14, 24), 0], "#3d6b2f"))
        objects[-1]["s"][2] = objects[-1]["s"][0]
    for x in (-360, 360):
        for k in range(4):
            objects.append(prop("tyres", x * 1.08, 0, (k - 1.5) * 4, 0, [2.4, 2.1, 2.4], "#1b1b1b"))
    objects.append(prop("sign", 0, 0, -60, 0, [24, 7, 0.4], "#202028", text="FIGURE EIGHT", textColor="#e8b030"))
    return {
        "format": 1, "name": "Figure Eight", "author": "MapKit examples",
        "environment": {"weather": "clear", "fog": {"on": True, "color": "#a9b4bf", "start": 120, "end": 1600}},
        "track": {"closed": True, "start": 60, "nodes": nodes, "grid": GRID},
        "ai": {"margin": 3, "spacing": 16, "heightWeight": 4, "zones": []},
        "objects": objects,
    }


def jump_park():
    nodes = []
    # North straight west to east with a crest; east hairpin; south straight with a ramp jump; west bend.
    for x, y in [(-260, 0), (-150, 0), (-60, 6), (0, 10), (60, 3), (150, 0), (260, 0)]:
        nodes.append(node(x, y, 140, 13))
    # East hairpin round (300, 70), radius 70, from north to south.
    for d in (30, 90, 150):
        t = math.radians(d)
        nodes.append(node(300 + 70 * math.sin(t), 0, 70 + 70 * math.cos(t), 13, 0, "kerb", "kerb+barrier"))
    for x in (220, 80, -80, -220):
        nodes.append(node(x, 0, 0, 13))
    # West hairpin round (-300, 70), from south to north.
    for d in (30, 90, 150):
        t = math.radians(d)
        nodes.append(node(-300 - 70 * math.sin(t), 0, 70 - 70 * math.cos(t), 13, 0, "kerb", "kerb+barrier"))
    objects = [
        prop("ramp", 40, 0, 0, -90, [16, 3.2, 14], "#c9a64a"),
        prop("ramp", -45, 0, 0, 90, [16, 2.4, 22], "#c9a64a"),
    ]
    for z in (-9, 9):
        objects.append(prop("barrel", 0, 0, z))
    for k in range(10):
        objects.append(prop("cone", 360 - k * 8, 0, 70 + 26 * math.cos(k / 3), 0, [1, 1.6, 1], "#ff6a10", solid=False))
    for i in range(12):
        objects.append(prop("light", -260 + i * 48, 14, 168, 0, [1, 1, 1], "#ffd9a0", range=40, intensity=3))
    objects.append(prop("sign", 0, 0, 180, 180, [30, 8, 0.4], "#18181f", text="JUMP PARK", textColor="#ff40c0"))
    return {
        "format": 1, "name": "Jump Park", "author": "MapKit examples",
        "environment": {"weather": "clear", "fog": {"on": True, "color": "#c9b89a", "start": 100, "end": 1300}, "ground": {"color": "#8a7a5a"}},
        "track": {"closed": True, "start": 100, "nodes": nodes, "grid": GRID},
        "ai": {"margin": 3, "spacing": 16, "heightWeight": 3, "zones": [
            {"from": 180, "to": 360, "grip": 1, "jump": True},
            {"from": 470, "to": 560, "grip": 0.8, "jump": False},
            {"from": 930, "to": 1090, "grip": 1, "jump": True},
        ]},
        "objects": objects,
    }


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


EXAMPLES = [("figure-eight", "FigureEight", "mapkit_figureeight", figure_eight),
            ("jump-park", "JumpPark", "mapkit_jumppark", jump_park),
            ("canyon", "CanyonRun", "mapkit_canyon", canyon)]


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
