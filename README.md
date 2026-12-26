# OSRS NPC & Object Viewer

A website where you can scroll through every NPC and object in Old School RuneScape, or in RuneScape as it was in 2012 and 2013, see a picture and name for each one, and open any of them in a 3D viewer that plays animations.

**Live site:** https://c1e2007.github.io/osrs-npc-viewer/

## What it does

- **Catalog:** scroll a grid of cards, one per NPC or object, each with a picture, name and ID. You can filter by name, sort by ID, name or combat level, and show only animated ones.
- **3D viewer:** click a card to spin and zoom the model.
- **Animations:** the viewer lists the NPC's own animations (standing, walking, running and turning), plus every other animation that uses the same skeleton, so you can try attack, death and emote animations on it too. Objects with animations (fires, waterfalls and so on) play as well.

## 3D map and newer NPCs (December 2026)

`map.html` is a fly-around 3D map of RuneScape as of December 2026, and `rs3-npcs.html` shows that game's NPCs. Both read the cache (build 952) straight from the [OpenRS2 Archive](https://archive.openrs2.org) in your browser and keep what they fetched, so the first visit to an area is slow. The repository holds only a list of NPC names (`python -I tools/rs3_build.py` rebuilds it).

Still rough: some ground shows dark patches, some leaves may be missing, water is flat, nothing animates, and the map has no NPCs on it because the game files do not say where they stand.

## Switching caches

The menu at the top picks which game cache you are browsing.

| Menu entry | Cache | NPCs | Objects |
|---|---|---|---|
| Old School, rev 243 | OSRS, Dec 16, 2026 | 14,087 | 30,763 |
| RuneScape, build 736 (Oct 2012) | OpenRS2 id 313 | 14,249 | 29,486 |
| RuneScape, June 2013 | OpenRS2 id 285, before RuneScape 3 | 15,357 | 31,044 |

The RuneScape colours are approximate: textures are not drawn, and plain white textured faces use the texture's average colour, taken from the 2012 cache for both.

## Game data

The Old School data is built from the OSRS cache **revision 243 (Dec 16, 2026)**, the newest at build time and the same revision as the OpenRune server.

- 14,087 named NPCs and 30,763 named objects
- About 14,200 classic animations, grouped by skeleton

Not supported yet: the newer "skeletal" animation system (about 1,100 animations; around 400 NPCs use it for their idle pose). Textured faces show the texture's average colour instead of the full texture.

## Combat animations and effects

- **Combat animations only** (NPCs tab) lists NPCs that have a combat level and combat animations on their skeleton. Opening one shows only those animations: attacks, blocks and deaths.
- **Projectiles**, **Ground & AoE** and **Other effects** tabs: spot animations, each shown on a floor marked in game tiles. Step through them with the arrow keys.

The game files do not say which animation is a combat one, or what kind an effect is. Old School entries are read from the names RuneLite gives them. The RuneScape caches have no names: entries identical to an Old School one borrow its name, and the rest are estimates, shown as "Likely attack" and so on. Expect some misses and some wrong ones. Effects that depend on particles show little or nothing.

## Rebuilding the data

`tools/build-rs.sh` rebuilds the two RuneScape folders (`data/rs736`, `data/rs2013`) from the [OpenRS2 Archive](https://archive.openrs2.org).

`tools/build.sh <cache-tag>` downloads a cache from [abextm/osrs-cache](https://github.com/abextm/osrs-cache), decodes it and rewrites `data/`. It needs git, Python 3 with Pillow, and Java 17 or newer.

## Credits

- The RuneScape format details come from [rsmv](https://github.com/skillbert/rsmv), and the caches from the OpenRS2 Archive.
- Cache decoding uses [RuneLite](https://github.com/runelite/runelite)'s cache library (BSD 2-clause), fetched at build time.
- 3D rendering uses [three.js](https://threejs.org) (MIT); a copy is in `vendor/`, with its licence.
- RuneScape, Old School RuneScape and their content belong to Jagex. This is a fan-made, non-commercial viewer.
