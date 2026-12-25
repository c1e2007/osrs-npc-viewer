#!/usr/bin/env python3
"""Works out which animations are combat animations and what kind of effect each spot animation is.

Usage: python3 -I tools/classify.py <dir with AnimationID.java and SpotanimID.java> [site dir]

The caches do not flag either thing. Old School IDs have names (from RuneLite), so those are read from
the name. The RuneScape caches have no names: an entry that is provably the same as an Old School one
borrows its name; the rest are estimated and marked as such on the page.
"""
import collections, json, os, re, sys

names_dir = sys.argv[1]
site = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
data = os.path.join(site, 'data')

COMBAT = re.compile(r'ATTACK|DEFEND|DEATH|BLOCK|PUNCH|KICK|STAB(?!LE)|SLASH|CRUSH|SMASH|SWIPE|BITE|SHOOT'
                    r'|CAST(?!LE)|SPELL|SPECIAL|_SPEC(_|$)|MELEE|_HIT(_|$)|_DEF(_|$)|BREATH|FLINCH|_DIE(_|$)|DYING|THROW(?!N_BACK)')
NOT_COMBAT = re.compile(r'CHAT|EMOTE|_READY|_WALK|_RUN(_|$)|_TURN|_IDLE')
# order matters: the first match wins
EFFECTS = [('projectile', re.compile(r'TRAVEL|PROJ')),
           ('other', re.compile(r'LAUNCH')),  # plays on whoever is attacking
           ('impact', re.compile(r'IMPACT|_HIT(_|$)')),
           ('ground', re.compile(r'AOE|FLOOR|GROUND|POOL|PUDDLE|SPLAT|SPLASH|EXPLOSION|FALL|RUBBLE|DEBRIS|CRATER|MARKER'
                                 r'|TELEGRAPH|SHOCKWAVE|ERUPT|LANDING|TILE|WARNING|SHADOW(?!_(BLITZ|RUSH|BURST|BARRAGE))'))]


def load(path):
    with open(path) as f:
        return json.load(f)


def save(path, value):
    with open(path, 'w') as f:
        json.dump(value, f, separators=(',', ':'))


def names(file):
    with open(os.path.join(names_dir, file)) as f:
        return {int(i): n for n, i in re.findall(r'public static final int (\w+) = (\d+);', f.read())}


def all_seqs(folder):
    out = {}
    for f in os.listdir(os.path.join(folder, 'anims')):
        for sid, seq in load(os.path.join(folder, 'anims', f)).items():
            out[int(sid)] = (int(f[:-5]), seq)
    return out


def kind_of(name):
    if re.search(r'DEATH|_DIE(_|$)|DYING', name):
        return 'death'
    if re.search(r'DEFEND|BLOCK|_DEF(_|$)|FLINCH|_HIT(_|$)', name):
        return 'defend'
    return 'attack'


anim_names, spot_names = names('AnimationID.java'), names('SpotanimID.java')
os_seqs = all_seqs(data)
os_fx = {r[0]: (r[1], r[2]) for r in load(os.path.join(data, 'fx', 'fx.json'))}

for key in ('osrs', 'rs736', 'rs2013'):
    rs = key != 'osrs'
    folder = os.path.join(data, key) if rs else data
    fx = os.path.join(folder, 'fx')
    seqs = all_seqs(folder)
    priority = {int(k): v for k, v in load(os.path.join(fx, 'priority.json')).items()} if rs else {}
    movement = set(load(os.path.join(folder, 'movement.json'))) if rs else set()

    # combat animations: {seq id: [name or null, kind]}
    combat, skeletons = {}, set()
    for sid, (fm, seq) in seqs.items():
        name = anim_names.get(sid)
        if rs and name is not None and not (sid in os_seqs and os_seqs[sid][1][1] == seq[1]):
            name = None  # same number, different animation
        if name is not None:
            if not COMBAT.search(name) or NOT_COMBAT.search(name):
                continue
            entry = [name, kind_of(name)]
        else:
            # RuneScape only: combat animations play once and override the others
            if not rs or sid in movement or priority.get(sid, -1) < 6 or seq[2] > 0:
                continue
            entry = [None, 'death' if priority[sid] >= 10 else 'attack']
        combat[sid] = entry
        skeletons.add(fm)
    save(os.path.join(folder, 'combat.json'), {'fms': sorted(skeletons), 'seqs': combat})

    # effects: the extractor's rows plus [type, name or null]
    rows, count = [], collections.Counter()
    for r in load(os.path.join(fx, 'fx.json')):
        r = r[:12]  # drop the columns an earlier run added
        sid, model, anim, w, h, d = r[0], r[1], r[2], r[8], r[9], r[10]
        name = spot_names.get(sid)
        if rs and name is not None and os_fx.get(sid) != (model, anim):
            name = None
        kind = next((k for k, rx in EFFECTS if name and rx.search(name)), None)
        if kind is None:  # go by the shape of the model
            if d >= 2.5 * max(w, h, 1):
                kind = 'projectile'
            elif min(w, d) >= 64 and h * 4 < max(w, d):
                kind = 'ground'
            else:
                kind = 'other'
        count[kind] += 1
        rows.append(r + [kind, name])
    save(os.path.join(fx, 'fx.json'), rows)
    print(key, 'combat anims', len(combat), 'named', sum(1 for v in combat.values() if v[0]),
          'skeletons', len(skeletons), 'effects', dict(count))
