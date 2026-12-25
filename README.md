# RuneScape NPC & Object Viewer

A website where you can scroll through every NPC and object in RuneScape, see a picture and name for each one, and open any of them in a 3D viewer that plays animations. A menu at the top switches between game versions.

**Live site:** https://c1e2007.github.io/osrs-npc-viewer/

## What it does

- **Catalog:** scroll a grid of cards, one per NPC or object, each with a picture, name and ID. You can filter by name, sort by ID, name or combat level, and show only animated ones.
- **3D viewer:** click a card to spin and zoom the model.
- **Animations:** the viewer lists the NPC's own animations (standing, walking, running and turning), plus every other animation that uses the same skeleton, so you can try attack, death and emote animations on it too. Objects with animations (fires, waterfalls and so on) play as well.

## Game data

| Version | NPCs | Objects | Animations |
|---|---|---|---|
| Old School, rev 243 (Dec 16, 2026) | 14,087 | 30,763 | about 14,200 |
| RuneScape 2, build 736 (Oct 9, 2012), from the [OpenRS2 Archive](https://archive.openrs2.org) | 14,249 | 29,486 | 17,812 |
| RuneScape after the Evolution of Combat (June 22, 2013), from the OpenRS2 Archive | 15,357 | 31,044 | 19,732 |

Not supported yet: Old School's newer "skeletal" animations (about 1,100; around 400 NPCs use them for their idle pose). Textured faces show a plain colour instead of the full texture.

## Rebuilding the data

- Old School: `tools/build.sh <cache-tag>` downloads a cache from [abextm/osrs-cache](https://github.com/abextm/osrs-cache), decodes it and rewrites `data/`.
- RuneScape 2 and 2013: `tools/build_rs2.sh <cache-folder> <name>` reads a downloaded cache folder and writes `data/<name>/`. Add `new` at the end for 2013-era caches.

Both need git, Python 3 with Pillow, and Java 17 or newer.

## Credits

- Cache decoding uses [RuneLite](https://github.com/runelite/runelite)'s cache library (BSD 2-clause), fetched at build time.
- 3D rendering uses [three.js](https://threejs.org) (MIT); a copy is in `vendor/`, with its licence.
- Old School RuneScape and its content belong to Jagex. This is a fan-made, non-commercial viewer.
