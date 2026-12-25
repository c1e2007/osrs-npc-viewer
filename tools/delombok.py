import re,sys,os
# Lightweight delombok: handles @Data/@Value/@AllArgsConstructor on (nested) classes.
def find_block(s, start):
    # s[start] == '{'; return index of matching '}'
    d=0
    i=start
    while i < len(s):
        c=s[i]
        if c=='"':
            i+=1
            while s[i]!='"':
                if s[i]=='\\': i+=1
                i+=1
        elif c=="'":
            i+=1
            while s[i]!="'":
                if s[i]=='\\': i+=1
                i+=1
        elif c=='{': d+=1
        elif c=='}':
            d-=1
            if d==0: return i
        i+=1
    raise Exception('unbalanced')

def fields_of(body):
    # top-level field decls in class body (depth 0 statements)
    out=[]; d=0; cur=''
    i=0
    while i<len(body):
        c=body[i]
        if c=='{':
            if d==0: cur=''  # start of method/nested -> discard
            d+=1
        elif c=='}':
            d-=1
            if d==0: cur=''; i+=1; continue
        elif d==0:
            if c==';':
                st=cur.strip()
                st=re.sub(r'//[^\n]*','',st)
                st=re.sub(r'/\*.*?\*/','',st,flags=re.S).strip()
                st=re.sub(r'@\w+(\([^)]*\))?','',st).strip()
                m=re.match(r'^((?:(?:public|private|protected|static|final|transient|volatile)\s+)*)([\w.<>\[\], ?]+?)\s+(\w+)\s*(=.*)?$',st,re.S)
                if m and '(' not in (m.group(2)):
                    mods=m.group(1).split(); out.append((mods,m.group(2).strip(),m.group(3),m.group(4) is not None))
                cur=''
            else: cur+=c
        i+=1
    return out

def process(s):
    changed=True
    pos=0
    res=s
    for m in list(re.finditer(r'((?:@\w+(?:\([^)]*\))?\s*)+)((?:public|private|protected|static|final|abstract|\s)*)class\s+(\w+)[^{]*\{', s)):
        anns=m.group(1)
        if not re.search(r'@(Data|Value|AllArgsConstructor)\b',anns): continue
    return s

def transform(s):
    out=[]; i=0
    pat=re.compile(r'((?:@[\w.]+(?:\([^)]*\))?\s*)+)((?:public|private|protected|static|final|abstract)\s+)*class\s+(\w+)[^{;]*\{')
    while True:
        m=pat.search(s,i)
        if not m: break
        anns=m.group(1); name=m.group(3)
        ob=m.end()-1; cb=find_block(s,ob)
        body=s[ob+1:cb]
        body=transform(body)  # nested
        extra=''
        isData='@Data' in anns; isValue='@Value' in anns; allargs='@AllArgsConstructor' in anns
        if isData or isValue or allargs:
            fl=[f for f in fields_of(body) if 'static' not in f[0]]
            ctor=None
            if isValue or allargs: ctor=fl
            elif isData:
                req=[f for f in fl if 'final' in f[0] and not f[3]]
                if req: ctor=req
            if ctor is not None and not re.search(r'\b'+name+r'\s*\('+(r'\s*\)' if not ctor else r'\s*[^)\s]'), body):
                extra+='\n\tpublic %s(%s){%s}\n'%(name,', '.join('%s %s'%(t,n) for _,t,n,_ in ctor),' '.join('this.%s=%s;'%(n,n) for _,_,n,_ in ctor))
            if isData or isValue:
                for mods,t,n,init in fl:
                    cap=n[0].upper()+n[1:]
                    g=('is' if t=='boolean' else 'get')+cap
                    if not re.search(r'\b'+g+r'\s*\(',body): extra+='\tpublic %s %s(){return %s;}\n'%(t,g,n)
                    if 'final' not in mods and not isValue and not re.search(r'\bset'+cap+r'\s*\(',body):
                        extra+='\tpublic void set%s(%s v){this.%s=v;}\n'%(cap,t,n)
        out.append(s[i:ob+1]+body+extra); i=cb
    out.append(s[i:])
    return ''.join(out)

for root,_,files in os.walk(sys.argv[1]):
    for f in files:
        if f.endswith('.java') and not root.endswith('lombok') and 'lombok' not in root:
            p=os.path.join(root,f); s=open(p).read()
            if '@Data' in s or '@Value' in s or '@AllArgsConstructor' in s:
                open(p,'w').write(transform(s))
