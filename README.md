# OSRS NPC & Object Viewer

A website where you can scroll through every NPC and object in Old School RuneScape, see a picture and name for each one, and open any of them in a 3D viewer that plays animations.

**Live site:** https://c1e2007.github.io/osrs-npc-viewer/

## What it does

- **Catalog:** scroll a grid of cards, one per NPC or object, each with a picture, name and ID. You can filter by name, sort by ID, name or combat level, and show only animated ones.
- **3D viewer:** click a card to spin and zoom the model.
- **Animations:** the viewer lists the NPC's own animations (standing, walking, running and turning), plus every other animation that uses the same skeleton, so you can try attack, death and emote animations on it too. Objects with animations (fires, waterfalls and so on) play as well.

## Game data

Built from the OSRS cache **revision 243 (Dec 16, 2026)**, the newest at build time and the same revision as the OpenRune server.

- 14,087 named NPCs and 30,763 named objects
- About 14,200 classic animations, grouped by skeleton

Not supported yet: the newer "skeletal" animation system (about 1,100 animations; around 400 NPCs use it for their idle pose). Textured faces show the texture's average colour instead of the full texture.

## Rebuilding the data

`tools/build.sh <cache-tag>` downloads a cache from [abextm/osrs-cache](https://github.com/abextm/osrs-cache), decodes it and rewrites `data/`. It needs git, Python 3 with Pillow, and Java 17 or newer.

## Credits

- Cache decoding uses [RuneLite](https://github.com/runelite/runelite)'s cache library (BSD 2-clause), fetched at build time.
- 3D rendering uses [three.js](https://threejs.org) (MIT); a copy is in `vendor/`, with its licence.
- Old School RuneScape and its content belong to Jagex. This is a fan-made, non-commercial viewer.
