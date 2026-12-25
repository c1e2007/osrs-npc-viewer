# RuneScape caches

RuneScape (not Old School) game caches from the [OpenRS2 Archive](https://archive.openrs2.org). The content belongs to Jagex.

| Folder | What it is | OpenRS2 id |
|---|---|---|
| `rs-build736-2012-10-09` | Build 736. The archive lists 2205 of 2576 map keys (`keys.json`). | 313 |
| `rs-2013-06-22` | 22 June 2013, before RuneScape 3. | 285 |

Each zip is split into parts under 100 MB. Join them, then unzip:

```bash
cat rs-build736-2012-10-09/*.part* > rs-build736-2012-10-09.zip
cat rs-2013-06-22/*.part* > rs-2013-06-22.zip
sha256sum --ignore-missing -c SHA256SUMS.txt
```
