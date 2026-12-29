import re,json,html
B='/home/user/jamesveug/againstthestormapi/ATS_API/Scripts/Helpers/Enums/'
def parse(f):
    out=[]
    s=open(B+f+'.cs',encoding='utf-8-sig').read()
    for m in re.finditer(r'((?:[ \t]*///[^\n]*\n)+)[ \t]*(\w+) = (-?\d+),',s):
        d=re.sub(r'^\s*/// ?','',m[1],flags=re.M)
        su=re.search(r'<summary>(.*?)</summary>',d,re.S); n=re.search(r'<name>(.*?)</name>',d)
        r=dict(id=m[2],desc=html.unescape(re.sub(r'</?p>','',su[1]).strip().replace('\n',' ')) if su else '',name=html.unescape(n[1]) if n else None)
        for t,v in re.findall(r'<(\w+)>(.*?)</\1>',d):
            if t not in('summary','name','p'): r[t]=v
        if r['name']: out.append(r)
    return out
