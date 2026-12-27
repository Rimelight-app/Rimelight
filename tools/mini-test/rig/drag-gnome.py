src=open('/home/claude/bin/mini-gnome.py').read().split("term=subprocess")[0].replace("'6000'","'500'")
exec(src)
for i in range(40):
    time.sleep(.25)
    if mini(): break
time.sleep(2); m=mini(); f=float(os.environ['SCALE'])
ev("""global._rec=()=>{global._t=[];const w=global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()=='Rimelight Mini Player');global._id=global.stage.connect('after-paint',()=>{const [x,y]=global.get_pointer();const r=w.get_frame_rect();global._t.push([x-r.x,y-r.y,x,y])})};1""")
def run(name,a,b,n,hold=.6):
    global m
    m=mini(); x,y=m['x']+60,m['y']+50; move(x,y); btn(1); ev('global._rec();1'); path((x,y),(x+a,y+b),n); time.sleep(hold); t=ev('global.stage.disconnect(global._id);global._t'); btn(0); time.sleep(.3)
    mv=[p for i,p in enumerate(t) if i and p[2:]!=t[i-1][2:]]; ds=[round(((p[0]-60)**2+(p[1]-50)**2)**.5) for p in mv]
    # going back and forth: the window's own steps against the direction
    wx=[p[2]-p[0] for p in t]; back=sum(1 for i in range(1,len(wx)) if (wx[i]-wx[i-1])*(1 if a>0 else -1)<0)
    q=mini(); print(f"{name}: frames {len(t)}, distance to the pointer while moving median {sorted(ds)[len(ds)//2] if ds else '-'} max {max(ds) if ds else '-'}, steps backwards {back}, at rest off by {round(t[-1][0]-60)},{round(t[-1][1]-50)}, after release {q['x']-m['x']-a},{q['y']-m['y']-b}")
for r in range(6):
    run('fast ',-900,-500,60); run('slow ',300,200,250); run('back ',500,250,120)
p.terminate()
