"""New melee tiles, drawn in the melee sheets' own colour numbers: 0 clear, 3 black, the rest EGA."""
import numpy as np, math, random
B,G,K,R,M,W_,Y=1,2,3,4,5,6,14   # blue green black red magenta brown yellow
GR,DK,LB,LG,LC,LR,WH=7,8,9,10,11,12,15
C=28
def T(w=1,h=1): return np.zeros((int(h*C),int(w*C)),np.uint8)
def rng(s): return random.Random(s)
def over(d,s,x,y):
    for j in range(s.shape[0]):
        for i in range(s.shape[1]):
            if s[j,i] and 0<=y+j<d.shape[0] and 0<=x+i<d.shape[1]: d[y+j,x+i]=s[j,i]
def grid(rows,key):
    a=np.zeros((len(rows),max(map(len,rows))),np.uint8)
    for j,r in enumerate(rows):
        for i,c in enumerate(r): a[j,i]=key.get(c,0)
    return a
def runs(a,r,n,cols,l=(2,4)):
    """short horizontal dashes, as the originals' ground is made of"""
    h,w=a.shape
    for _ in range(n):
        x,y,k,c=r.randrange(w),r.randrange(h),r.randint(*l),r.choice(cols)
        for i in range(k): a[y,(x+i)%w]=c
TUFT=grid(["1.1",".1."],{'1':1})
def tufts(a,r,n,c):
    h,w=a.shape
    for _ in range(n):
        x,y=r.randrange(w-4),r.randrange(h-3)
        for i,j in((0,0),(2,0),(1,1)): a[y+j,x+i]=c
# ---- grounds
def forest_floor(s):
    r=rng(s);a=T();a[:]=G;runs(a,r,34,[DK,K],(1,3));runs(a,r,14,[W_],(2,3));tufts(a,r,4,LG);return a
def forest_path(s):
    r=rng(s);a=T();a[:]=W_;runs(a,r,70,[DK],(2,4));runs(a,r,6,[G],(1,2));return a
def bamboo_floor(s):
    r=rng(s);a=T();a[:]=W_;runs(a,r,40,[Y],(1,3));runs(a,r,26,[DK],(1,3));runs(a,r,8,[G],(1,3));return a
def gravel(s):
    r=rng(s);a=T();a[:]=GR;runs(a,r,60,[WH],(1,2));runs(a,r,14,[DK],(1,2));return a
def paving(s):
    r=rng(s);a=T();a[:]=GR
    for j in range(4):
        y=j*7;a[y,:]=DK;o=0 if j%2 else 7
        for x in range(o,C,14): a[y:y+7,x]=DK
        a[y+1,:][a[y+1,:]==GR]=WH
    runs(a,r,8,[DK],(1,2));runs(a,r,4,[G],(1,2));return a
def camp_floor(s):
    r=rng(s);a=T();a[:]=W_;runs(a,r,34,[DK],(2,4));runs(a,r,14,[GR],(1,2));runs(a,r,4,[G],(1,2));return a
def river(s):
    r=rng(s);a=T();a[:]=B
    runs(a,r,26,[LB],(3,8));runs(a,r,7,[LC],(2,5));runs(a,r,2,[WH],(2,3));return a
def shallows(s):
    r=rng(s);a=T();a[:]=LB
    runs(a,r,30,[LC],(3,7));runs(a,r,8,[B],(2,5));runs(a,r,8,[GR],(1,3));runs(a,r,5,[WH],(2,3));return a
def bank(top,s):
    """a strip laid over the water's edge: grass, a dark lip, foam. top: land is above"""
    r=rng(s);a=T()
    e=5
    for x in range(C):
        e=max(4,min(8,e+r.choice((-1,0,0,1))));
        if x>C-5: e+= (5>e)-(5<e)
        for y in range(e): a[y,x]=G
        a[e,x]=W_;a[e+1,x]=K
        if r.random()<.6:a[e+3,x]=LC
        if r.random()<.35:a[e+4,x]=WH
    t=a[:4];runs(t,r,8,[LG,DK],(1,2))
    return a if top else a[::-1].copy()
# ---- trees
def crown(d,seed):
    """a broadleaf crown from above: bunches of leaves, each lit from the upper left, d pixels across, with its shadow"""
    r=rng(seed);n=d+4;c=(d-1)/2;a=np.zeros((n,n),np.uint8);body=np.zeros((n,n),bool)
    pr=4.6 if d<30 else 6.2
    pts=[]
    rings=[(c-pr+.6,1)]
    q=c-pr+.6
    while q>pr*.9:
        k=max(4,int(2*math.pi*q/(pr*1.35)));o=r.random()*6
        for i in range(k):
            t=o+2*math.pi*i/k;w=r.uniform(-.8,.8);pts.append((q+w,c+(q+w)*math.cos(t),c+(q+w)*math.sin(t),pr*r.uniform(.85,1.12)))
        q-=pr*.95
    pts.append((0,c,c,pr))
    pts.sort(key=lambda p:-p[0]+ (p[1]+p[2]-2*c)*-.0+r.uniform(-2,2))   # the outer bunches first, the top last
    for q,px,py,rr in pts:
        side=-((px-c)+(py-c))/(d*.95)           # the crown's own light
        for y in range(max(0,int(py-rr-1)),min(n,int(py+rr+2))):
            for x in range(max(0,int(px-rr-1)),min(n,int(px+rr+2))):
                u=(x-px)/rr;v=(y-py)/rr;z=1-u*u-v*v+r.uniform(-.16,.16)
                if z<=0:continue
                l=-(u+v)*.55+side*.75+r.uniform(-.24,.24)
                a[y,x]=K if (z<.2 and u+v>.1) else LG if l>.3 else G if l>-.62 else (K if (x+y)&1 else G)
                body[y,x]=True
    for _ in range(d//6):
        x,y=r.randrange(4,d-4),r.randrange(4,d-4)
        if a[y,x]==G:a[y,x]=W_;a[y,x+1]=K
    return shadow(a,body)
def shadow(a,body):
    n=a.shape[0];o=a.copy()
    for y in range(n):
        for x in range(n):
            if body[y,x]:continue
            if any(0<=y+j<n and 0<=x+i<n and body[y+j,x+i] for i,j in((1,0),(-1,0),(0,1),(0,-1)))or(x>1 and y>1 and body[y-2,x-2]):o[y,x]=K
    return o
def cedar(d,seed):
    """a cedar from above: rings of drooping boughs round the tip"""
    r=rng(seed);n=d+3;a=np.zeros((n,n),np.uint8);c=d/2-.5;arms=11;ph=r.random()*6
    for y in range(n):
        for x in range(n):
            u,v=x-c,y-c;q=math.hypot(u,v)/(d/2);t=math.atan2(v,u)
            saw=abs(((t*arms/(2*math.pi)+ph)%1)-.5)*2
            if q<=.72+.28*saw:
                ring=(q*3.2+saw*.45)%1
                l=-(u+v)/(d*.7)
                a[y,x]=K if ring<.2 else LG if ring>.68 and l+r.uniform(-.2,.2)>-.12 else G
                if ring>.88 and l<-.3:a[y,x]=DK
    a[int(c),int(c)]=LG;a[int(c)+1,int(c)]=W_
    o=a.copy()
    for y in range(n):
        for x in range(n):
            if not a[y,x] and ((x and a[y,x-1])or(y and a[y-1,x])or(x>1 and y>1 and a[y-2,x-2])):o[y,x]=K
    return o
def cell(s,w=1,h=1,dx=0,dy=0):
    a=T(w,h);over(a,s,(a.shape[1]-s.shape[1])//2+dx,(a.shape[0]-s.shape[0])//2+dy);return a
def trunk(w,h):
    """a tree's foot, on its shadow"""
    t=np.zeros((h+3,w+6),np.uint8);t[h-2:h+3,0:w+6]=K;t[h-2,0]=t[h+2,0]=t[h-2,-1]=t[h+2,-1]=0
    t[0:h+1,2:w+4]=K;t[0:h,3:w+3]=W_;t[0:h,3]=Y;t[0:h,w+1:w+3]=DK
    for y in range(1,h,3):t[y,4+y%max(1,w-3)]=DK
    return t
def tree1(s): return cell(crown(25,s))
def tree2(s): return cell(crown(50,s),2,2)
def cedar1(s): return cell(cedar(25,s))
def cedar2(s): return cell(cedar(50,s),2,2)
stump=lambda:cell(grid([
"....KKKKKK....","..KKYWYYWYKK..",".KWYYWWWWYYWK.","KWYWWYYYYWWYWK","KYWWYWWWWYWWYK","KYWYWWKKWWYWYK","KYWWYWWWWYWWYK","KWYWWYYYYWWYWK",
"KKWYYWWWWYYWKK","KWKKYWYYWYKKWK","KWWWKKKKKKWWWK","GKWKWWWKWWKWKG",".GKKGKKKGKKKG."],{'K':K,'Y':Y,'W':W_,'G':LG}))
def log():
    a=T(2,1)
    for x in range(4,52):
        for y in range(9,20):
            t=y-9;a[y,x]=K if t in(0,10) else W_ if t<4 else (W_ if (x*3+t*5)%7 else DK) if t<8 else DK
    r=rng(5)
    for _ in range(9):
        x=r.randrange(9,48);y=r.randrange(11,17);a[y,x:x+4]=np.where(a[y,x:x+4]>0,DK,0)
    for _ in range(8):
        x=r.randrange(9,46);y=r.choice((10,11,12));a[y,x:x+3]=LG if r.random()<.5 else G
    e=grid([".KKK.","KYWYK","KWYWK","KYWYK","KWYWK","KYKYK","KWYWK","KYWYK","KWYWK","KYWYK",".KKK."],{'K':K,'Y':Y,'W':W_});over(a,e,2,9)
    for x in(18,34):a[5:9,x]=K;a[5:9,x+1]=W_;a[5:9,x+2]=K
    a[20,6:52]=K
    return a
def boulder(s):
    r=rng(s);a=T();pts=[(13+r.uniform(-1,1),14,10,8.5),(9,16,6,5.5),(18,12,6,6)]
    for y in range(C):
        for x in range(C):
            z=max(1-((x-px)/rx)**2-((y-py)/ry)**2 for px,py,rx,ry in pts)
            if z>0:
                l=-(x-13)/14-(y-14)/11+r.uniform(-.16,.16)
                a[y,x]=K if z<.12 else WH if l>.62 else GR if l>-.12 else DK
    for y in range(C-1,1,-1):
        for x in range(C-1,1,-1):
            if not a[y,x] and a[y-1,x-1]:a[y,x]=K
    for i in range(5):x=8+i;a[13+i//2,x]=DK;a[18-i//3,14+i]=K
    for _ in range(9):
        x,y=r.randrange(5,18),r.randrange(15,22)
        if a[y,x]:a[y,x]=G
    return a
def fern(s):
    """undergrowth: arching fronds"""
    r=rng(s);a=T()
    for x,y in((8,10),(20,9),(13,20)):
        x+=r.randrange(-2,3);y+=r.randrange(-1,3)
        for dx,dy in((-1,0),(1,0),(-1,-.7),(1,-.7),(-.7,.6),(.7,.6),(0,-1)):
            for i in range(1,8):
                px=int(round(x+dx*i));py=int(round(y+dy*i+(i*i)/16))
                if 0<=px<C and 0<=py<C-1:
                    a[py,px]=LG if i%2 or i>5 else G
                    if a[py+1,px]==0:a[py+1,px]=K
        a[y,x]=Y
    return a
# ---- bamboo
def bamboo(s,n=6,w=1):
    """culms standing in the cell, seen a little from the front, leaves drooping from the joints"""
    r=rng(s);h=C+10;a=np.zeros((h,int(w*C)),np.uint8);W=a.shape[1]
    st=sorted((r.randrange(h-9,h-1),int((i+.5)*(W-6)/n+r.uniform(-1.5,1.5))+2) for i in range(n))
    for foot,x in st:
        top=max(2,foot-r.randrange(25,32));lean=r.choice((-1,0,0,1))
        for i in range(-2,4):
            if 0<=x+i<W and foot<h: a[foot,x+i]=K
        j0=r.randrange(6)
        for y in range(top,foot):
            xx=x+(lean if y<top+9 else 0)
            if not 0<=xx<W-2:continue
            jt=(y+j0)%7==0
            a[y,xx]=Y if jt else LG;a[y,xx+1]=K if jt else G;a[y,xx+2]=K
        for k in range(5):
            y=top+r.randrange(0,14);sx=r.choice((-1,1));xx=x+lean
            L=r.randrange(4,7)
            for i in range(L):
                px,py=xx+sx*(i+1),y+(i*i)//7
                if 0<=px<W and 0<=py<h-1:
                    a[py,px]=LG if i<L-1 else G
                    if a[py+1,px] in(0,G):a[py+1,px]=G if i<L-2 else K
    return a
def shoots(s):
    r=rng(s);a=T()
    g=grid(["..K..",".KYK.",".KWK.","KYWYK","KWWDK","KWYDK",".KKK."],{'K':K,'Y':Y,'W':W_,'D':DK})
    for x,y in((4,6),(16,3),(11,16)):over(a,g,x+r.randrange(-1,2),y+r.randrange(-1,2))
    return a
def cut(s):
    a=T();g=grid([".KKK.","KYYGK","KYKGK","KYYGK","KLGGK","KLGGK",".KKK."],{'K':K,'Y':Y,'G':G,'L':LG})
    for x,y in((3,4),(13,7),(20,3),(7,16),(18,17)):over(a,g,x,y)
    return a
def bamboo_down():
    a=T(2,1)
    for k,(y,x0,x1) in enumerate(((7,3,48),(13,8,54),(19,2,44))):
        for x in range(x0,x1):
            jt=(x+k*3)%9==0
            yy=y+(x-x0)//22
            a[yy,x]=Y if jt else LG;a[yy+1,x]=K if jt else G;a[yy+2,x]=K
    return a
# ---- shrine
def torii():
    """two cells wide; the way goes between the posts"""
    a=T(2,1.5)
    def bar(x0,x1,y,h,c,lo):a[y:y+h,x0:x1]=c;a[y+h-1,x0:x1]=lo;a[y-1,x0:x1]=K;a[y+h,x0:x1]=K
    for x in(10,41):
        a[8:39,x-1]=K;a[8:39,x:x+4]=R;a[8:39,x]=LR;a[8:39,x+3]=W_;a[8:39,x+4]=K
        a[35:39,x-2:x+6]=DK;a[35,x-2:x+6]=GR;a[39,x-2:x+6]=K
    bar(6,50,14,4,R,W_);a[14,6:50]=LR
    a[9:14,26:30]=R;a[9:14,25]=K;a[9:14,30]=K;a[10:13,27:29]=Y
    bar(2,54,5,4,R,W_);a[3:5,1:55]=K;a[5,2:54]=LR
    for x in(0,1,2):a[2,x]=K;a[3,x]=K;a[2,55-x]=K;a[3,55-x]=K
    a[4,0:3]=K;a[4,53:56]=K
    return a
lantern=lambda:cell(grid([
"......K......",".....KGK.....","....KGGDK....","..KKGGGDDKK..",".KWGGGGGDDDK.","KKKKKKKKKKKKK","..KGKYYYKDK..","..KGKYWYKDK..","..KGKYYYKDK..",
".KGGGGGGDDDK.",".KKKKKKKKKKK.","....KGGDK....","....KGGDK....","....KGGDK....","...KGGGDDK...","..KGGGGDDDK..",".KKKKKKKKKKK."],{'K':K,'G':GR,'D':DK,'Y':Y,'W':WH}))
def guardian(flip=False):
    g=grid([
"...KK.KK....","..KWGKGGK...","..KWGGGGK...",".KWWKGKGK...",".KGGGGGDK...",".KWWGGDK.KK.","..KGGGDKKGDK","..KWGGGKGGDK","..KWGGGGGGDK","..KWGKGGGDDK","..KWGKKGGDDK","..KGGKKGGDK.",
".KKKKKKKKKKK","KWWWWWWWWWDK","KGGGGGGGGDDK","KGGGGGGGGDDK","KKKKKKKKKKKK"],{'K':K,'G':GR,'D':DK,'W':WH})
    return cell(g[:,::-1] if flip else g)
def hall(w,h,s=1):
    """a shrine's hall from above: cypress bark in courses falling both ways from a ridge, gold on the beams"""
    r=rng(s);a=T(w,h);H,Wd=a.shape;m=H//2-2
    for y in range(H-3):
        inset=0
        for x in range(1,Wd-3):
            t=(m-y if y<m else y-m)
            course=t%6
            c=W_ if course<4 else DK if course==4 else K
            if y<m: c=W_ if course<3 else DK if course<5 else K
            if c==W_ and r.random()<.22:c=DK
            if c==W_ and y>m and course==0 and r.random()<.5:c=Y
            a[y,x]=c
    a[0,1:Wd-3]=K;a[H-4,1:Wd-3]=K;a[H-5,1:Wd-3]=Y;a[H-3,3:Wd-1]=K;a[H-2,3:Wd-1]=K
    a[:H-3,1]=K;a[:H-3,Wd-4]=K;a[3:H-1,Wd-3]=K;a[3:H-1,Wd-2]=K
    a[1:H-4,2]=R;a[1:H-4,3]=LR;a[1:H-4,Wd-5]=R;a[1:H-4,Wd-6]=LR
    a[m-3:m+4,2:Wd-4]=DK;a[m-3,1:Wd-3]=K;a[m+4,1:Wd-3]=K;a[m-2,2:Wd-4]=GR;a[m-1,2:Wd-4]=GR
    n=max(3,int(w*2))
    for i in range(n):
        x=8+i*(Wd-20)//(n-1);a[m-5:m+6,x:x+5]=K;a[m-4:m+5,x+1:x+4]=W_;a[m-4:m+5,x+1]=Y
    for x in(4,Wd-12):
        for k in range(8):
            for q in(0,1):a[m-8+k,x+k-q if x<20 else x+7-k-q]=Y if q else K;a[m+8-k,x+k-q if x<20 else x+7-k-q]=Y if q else K
    return a
def steps():
    a=T()
    for y in range(C):
        t=y%7;a[y,:]=[WH,GR,GR,GR,DK,DK,K][t]
    a[:,0:3]=DK;a[:,0]=K;a[:,3]=K;a[:,C-4]=K;a[:,C-3:]=DK;a[:,C-1]=K;a[:,1]=GR;a[:,C-3]=GR
    r=rng(2)
    for _ in range(8):a[r.randrange(C),r.randrange(4,24)]=G
    return a
def offering():
    a=T();a[8:22,4:24]=K;a[9:21,5:23]=W_;a[9:16,5:23]=DK
    for x in range(6,23,3):a[9:16,x]=Y;a[9:16,x+1]=W_
    a[16,5:23]=K;a[17,5:23]=Y;a[18:20,12:16]=Y;a[22,6:25]=K;return a
def sacred(s=77):
    a=cell(cedar(50,s),2,2)
    for x in range(12,45):
        y=int(31+4*math.sin((x-12)/32*math.pi))
        a[y-1:y+3,x]=[K,WH if x%4<2 else Y,Y if x%4<2 else W_,K]
    for x in(17,24,31,38):
        y=int(31+4*math.sin((x-12)/32*math.pi))+3
        over(a,grid(["WWK","KWW","WWK","KWW",".KK"],{'W':WH,'K':K}),x,y)
    return a
def fence_red(v=False):
    a=T()
    a[10:19,:]=K;a[11:13,:]=R;a[11,:]=LR;a[15:17,:]=R;a[13:15,:]=0;a[17:19,:]=0;a[17,:]=K;a[13,:]=K
    for x in(2,12,22):a[7:22,x-1:x+4]=K;a[8:21,x:x+3]=R;a[8:21,x]=LR;a[7:9,x:x+3]=Y
    return a.T.copy() if v else a
# ---- the bandits' camp
def fire():
    return cell(grid([
".......K..........","......KRK..K......",".....KRRK.KRK.....",".....KRYRKKRK.....","....KRYYRRRRK.....","....KRYWYRYRRK....","...KRYYWWYYYRK....","..KKRYWWWWYYRKK...",".KGKRYYWWWYRRKGK..","KGDKKRYYYYRRKKGDK.","KDKWWKRRRRKKWWKDK.",
".KWWWWWKKWWWWWWK..","KGKKKWWWWWWKKKKGK.","KDDKGGKKKKKGGKDDK.",".KKKGDKGGDKGDKKK..","....KKKDDKKKK....."],{'K':K,'R':R,'Y':Y,'W':WH,'G':GR,'D':DK}))
def fire2():
    a=fire();a[a==R]=LR
    return a
def crates():
    a=T()
    def box(x,y,w,h):
        a[y:y+h,x:x+w]=K;a[y+1:y+h-1,x+1:x+w-1]=W_;a[y+1:y+4,x+1:x+w-1]=Y
        for i in range(x+4,x+w-2,4):a[y+4:y+h-1,i]=DK
        a[y+4,x+1:x+w-1]=K
    box(3,3,13,12);box(14,7,12,11);box(6,14,14,12);return a
def barrels():
    b=grid(["..KKKKKK..",".KYWWWWYK.","KYWWDDWWYK","KWWDKKDWWK","KYWWDDWWWK","KKYWWWWYKK","KWKKKKKKWK","KGGGGGGGDK","KWYWWWDWDK","KWYWWWDWDK","KGGGGGGGDK",".KWYWWDDK.","..KKKKKK.."],{'K':K,'Y':Y,'W':W_,'D':DK,'G':GR})
    a=T();over(a,b,2,2);over(a,b,15,4);over(a,b,8,14);return a
def rack():
    a=T()
    for x in(4,22):a[6:24,x:x+3]=K;a[7:23,x+1]=W_
    for y in(10,18):a[y-1:y+3,3:26]=K;a[y:y+2,4:25]=W_;a[y,4:25]=Y
    for i,x in enumerate((8,12,16,20)):
        a[3:25,x]=GR;a[3:25,x+1]=K;a[3:7,x]=WH;a[1+i%2:3,x]=WH
        a[19:25,x]=R
    return a
def tent2():
    """the chief's tent, two cells by two, his cloth in stripes"""
    a=T(2,2)
    for y in range(4,52):
        half=int(6+(y-4)*.44);c=27
        for x in range(c-half,c+half+1):
            u=(x-c)/half;st=int((u+1)*5)
            a[y,x]=Y if (u<-.1 and (x*2+y)%5 and st%2) or (u>=-.1 and (x+y*3)%4==0) else W_ if u<.45 or (x+y)%3 else DK
            if y%8==7:a[y,x]=DK if (x+y//8)%4 else K
        a[y,c-half-1]=K;a[y,c+half+1]=K;a[y,c+half+2]=K if y>8 else a[y,c+half+2]
        a[y,c]=K
    a[3,20:35]=K;a[52,5:51]=K;a[53,8:52]=K
    for y in range(34,53):
        q=(y-34)//2+1;a[y,27-q:27+q]=K
        a[y,27-q-1]=Y;a[y,27+q]=Y
    for i in range(6):a[i,24+i//2]=W_;a[i,30-i//2]=W_
    for x0,sx in((5,-1),(49,1)):
        for i in range(5):a[min(55,51+i//2),x0+sx*i]=Y
    return a
def palisade(v=False,seed=3):
    r=rng(seed)
    if v:
        a=T()
        for y in range(C-1,-1,-1):pass
        for k in range(5):
            y=k*6-3
            for j in range(12):
                for i in range(7):
                    yy=y+j
                    if 0<=yy<C:
                        e=abs(i-3)
                        if j<e:continue
                        a[yy,10+i]=K if i in(0,6) or j==e else Y if i==2 else DK if i==5 else W_
        a[:,17]=np.where(a[:,17]==0,K,a[:,17]);return a
    a=T()
    for k in range(4):
        x=k*7;t=r.randrange(0,3)
        for i in range(7):
            e=abs(i-3);
            for y in range(3+t+e,26):
                a[y,x+i]=K if i in(0,6) or y==3+t+e else Y if i==2 and (y*3+k)%11 else DK if i==5 or (y*5+k*3)%13==0 else W_
    for y in(11,20):
        a[y,:]=K;a[y+1,:]=np.where(np.arange(C)%3,Y,W_);a[y+2,:]=K
    a[26,:]=K;return a
def gate():
    a=T(1,1)
    for x in(0,22):
        a[0:28,x:x+6]=K;a[1:27,x+1:x+5]=W_;a[1:27,x+2]=Y;a[1:27,x+4]=DK
    return a
def tower():
    """a watch tower, two cells high: a railed floor with a thatched roof on legs"""
    a=T(1.5,2)
    W=42
    for x in(5,34):
        a[28:54,x:x+4]=K;a[28:53,x+1:x+3]=W_;a[28:53,x+1]=Y
    for i in range(24):
        for q in(0,1):a[30+i,8+i+q]=W_ if not q else K;a[30+i,33-i+q]=W_ if not q else K
    a[20:30,2:41]=K;a[21:29,3:40]=W_
    for x in range(4,40,5):a[21:29,x]=DK
    a[21,3:40]=Y;a[29,3:40]=DK
    r=rng(4)
    for y in range(2,20):
        half=int(9+(y-2)*.7)
        for x in range(21-half,21+half):a[y,x]=Y if r.random()<.45 else W_ if r.random()<.8 else DK
        a[y,21-half]=K;a[y,21+half-1]=K
    a[1,13:30]=K;a[2,13:30]=W_;a[19,1:41]=K
    return a
def banner():
    a=T();a[2:26,7]=K;a[2:26,8]=W_;a[2:26,9]=K;a[2,8:21]=K;a[3,8:20]=W_;a[4:21,10:20]=K;a[5:20,10:19]=K
    a[5:20,10:19]=B;a[8:12,12:17]=WH;a[9:11,13:16]=B;a[14:16,12:17]=WH;a[17,13:16]=WH;a[4,10:20]=K;a[26,5:12]=K;return a
# ---- the river
def plank(horizontal=True,edge=None):
    r=rng(9);a=T()
    for x in range(C):
        for y in range(C):
            b=x//4;t=x%4
            a[y,x]=K if t==3 else Y if t==0 and (y+b)%9 else W_ if (y*7+b*5)%13 else DK
    if edge in('top','both'):
        a[0:6,:]=0;a[1,:]=K;a[2,:]=Y;a[3,:]=W_;a[4,:]=K
        for x in(2,16):a[0:7,x:x+4]=K;a[0:6,x+1:x+3]=R;a[0,x+1:x+3]=Y
    if edge in('bottom','both'):
        a[-6:,:]=0;a[-6,:]=K;a[-5,:]=Y;a[-4,:]=W_;a[-3,:]=K
        for x in(2,16):a[-8:-1,x:x+4]=K;a[-7:-1,x+1:x+3]=R;a[-7,x+1:x+3]=Y
    return a if horizontal else a.T.copy()
def stones(s):
    r=rng(s);a=T()
    g=[grid([".KKKKKK.","KWGGGGDK","KGGGGDDK","KGGGDDDK",".KKKKKK.","L.LL.LLL"],{'K':K,'W':WH,'G':GR,'D':DK,'L':LC}),
       grid(["..KKKKK..",".KWWGGGK.","KWGGGGGDK","KGGGGGDDK","KGGGGDDDK",".KKKKKKK.","LL.LLL.LL"],{'K':K,'W':WH,'G':GR,'D':DK,'L':LC})]
    for x,y,k in((2,4,0),(15,2,1),(8,13,1),(18,18,0)):over(a,g[k],x+r.randrange(-1,2),y+r.randrange(-1,2))
    return a
def reeds(s):
    r=rng(s);a=T()
    for _ in range(13):
        x=r.randrange(2,26);f=r.randrange(16,27);L=r.randrange(8,14);d=r.choice((-1,0,1))
        for i in range(L):
            xx=x+(d if i>L*2//3 else 0)
            if 0<=xx<C:a[f-i,xx]=LG if i%5 else G;
            if xx+1<C and i<L-3 and not a[f-i,xx+1]:a[f-i,xx+1]=G
        if r.random()<.45:a[f-L-2:f-L+1,x+d if x+d<C else x]=W_
    return a
def boat():
    a=T(2,1)
    for x in range(2,54):
        u=(x-28)/26;h=int(8.5*(1-abs(u)**2.6))
        for y in range(14-h,14+h+1):
            e=min(y-(14-h),14+h-y)
            a[y,x]=K if e==0 else W_ if e<3 else (DK if x%9 else K)
        if h>2:a[14-h+1,x]=Y
    for x in(16,36):a[8:21,x:x+4]=W_;a[8:21,x]=Y;a[8:21,x+4]=K
    for i in range(30):a[4+i//2 if 4+i//2<28 else 27,14+i]=Y if i<24 else W_
    return a
