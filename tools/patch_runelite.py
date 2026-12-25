# Makes the copied RuneLite cache classes compile with plain javac:
# stubs for lombok and guava, generated getters/setters, small fixes.
import os, re, subprocess, sys
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
def w(p, s):
    p = os.path.join(src, p); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(s)
for a in ['Data', 'Value', 'AllArgsConstructor', 'NoArgsConstructor']:
    w('lombok/%s.java' % a, 'package lombok; public @interface %s {}' % a)
w('lombok/experimental/Accessors.java', 'package lombok.experimental; public @interface Accessors { boolean chain() default false; }')
w('lombok/extern/slf4j/Slf4j.java', 'package lombok.extern.slf4j; public @interface Slf4j {}')
w('net/runelite/cache/Log.java', 'package net.runelite.cache;\npublic class Log { public void debug(String s,Object...a){} public void info(String s,Object...a){} public void warn(String s,Object...a){} public void error(String s,Object...a){} public void trace(String s,Object...a){} }')
w('com/google/common/collect/Multimap.java', 'package com.google.common.collect;\npublic interface Multimap<K,V> { boolean put(K k, V v); }')
w('com/google/common/collect/ArrayListMultimap.java', 'package com.google.common.collect;\nimport java.util.*;\npublic class ArrayListMultimap<K,V> implements Multimap<K,V> { public final Map<K,List<V>> map=new LinkedHashMap<>(); public static <K,V> ArrayListMultimap<K,V> create(){return new ArrayListMultimap<>();} public boolean put(K k,V v){map.computeIfAbsent(k,x->new ArrayList<>()).add(v);return true;} }')
R = os.path.join(src, 'net/runelite/cache')
for root, _, files in os.walk(R):
    for f in files:
        p = os.path.join(root, f); s = open(p).read()
        if '@Slf4j' in s:
            s = re.sub(r'(public class \w+[^{]*\{)', r'\1\n\tprivate static final net.runelite.cache.Log log = new net.runelite.cache.Log();', s, count=1)
            open(p, 'w').write(s)
subprocess.check_call([sys.executable, os.path.join(here, 'delombok.py'), os.path.join(src, 'net')])
p = os.path.join(R, 'definitions/TextureDefinition.java'); s = open(p).read()
s = s.replace('import net.runelite.cache.definitions.providers.SpriteProvider;', '')
i = s.find('public boolean method2680')
if i >= 0:
    j = s.index('{', i); d = 0
    for k in range(j, len(s)):
        if s[k] == '{': d += 1
        elif s[k] == '}':
            d -= 1
            if d == 0: break
    s = s[:i] + s[k + 1:]
open(p, 'w').write(s)
p = os.path.join(R, 'definitions/loaders/ObjectLoader.java'); s = open(p).read()
open(p, 'w').write(s.replace('def.setRotated(true)', 'def.setIsRotated(true)').replace('def.setHollow(true)', 'def.setIsHollow(true)'))
p = os.path.join(R, 'definitions/ModelDefinition.java'); s = open(p).read()
open(p, 'w').write(s.replace('private transient int[][] vertexGroups;', 'public transient int[][] vertexGroups;'))

# RS2 (2012-era) models: the flags byte has more bits than "face render types",
# and the trailing extra data is laid out differently, so read only what is needed.
p = os.path.join(R, 'definitions/loaders/ModelLoader.java'); s = open(p).read()
a = s.index('void decodeType1'); b = s.index('void decodeOldFormat')
seg = s[a:b].replace('if (var12 == 1)', 'if ((var12 & 1) == 1)')
i = seg.index('\t\tvar2.setOffset(var26);\n\t\tvar53 = var2.readUnsignedByte();')
j = seg.index('\t\t}\n', i) + 4
seg = seg[:i] + seg[j:]
open(p, 'w').write(s[:a] + seg + s[b:])
