import time,json,sys
from vm import VM
v=VM(); bad=0
def say(ok,t):
    global bad; bad+=not ok; print(('ok    ' if ok else 'FAIL  ')+t,flush=True)
def clients(): 
    r=v.hc('clients'); return r if isinstance(r,list) else []
def win(t): return next((c for c in clients() if c['title']==t),None)
MT,PT='Rimelight Mini Test','Rimelight Mini Player'
short=lambda c:c and {k:c[k] for k in('title','at','size','floating','pinned','fullscreen')}|{'ws':c['workspace']['name']}
def shot(n): v.h(f"grim /tmp/{n}.png; python3 /tmp/put.py {n}")
def log(): return v.cmd('grep seen /tmp/mini.log | tail -60')
v.cmd("printf 'import sys,urllib.request as u\\nn=sys.argv[1]+\\042.png\\042\\nu.urlopen(u.Request(\\042http://10.0.2.2:8765/\\042+n,data=open(\\042/tmp/\\042+n,\\042rb\\042).read(),method=\\042PUT\\042))' > /tmp/put.py")
v.h('pkill -f "[r]imelight-mini-tes[t]"; pkill -x foot; sleep 1; (foot -T terminal >/dev/null 2>&1 &); sleep 4')
v.h('(MINI_TEST_AUTO=25000 XDG_SESSION_TYPE=wayland /opt/mini/rimelight-mini-test --no-sandbox --disable-gpu >/tmp/mini.log 2>&1 &)')
for i in range(40):
    time.sleep(1.5)
    if win(MT): break
print('start:',[short(c) for c in clients()])
t=win('terminal') or next(c for c in clients() if 'foot' in c['class']); v.move(t['at'][0]+60,t['at'][1]+60); time.sleep(1); print('keyboard with:',v.hc('activewindow').get('title'))
for i in range(60):
    time.sleep(1)
    if win(PT): break
time.sleep(5); m=win(PT); print('mini:',short(m)); print(log())
if not m: sys.exit(1)
say(m['floating'] and m['pinned'],'floating and pinned'); say(m['size']==[340,124],f"size {m['size']}"); say(m['at']==[1024-352,640-136],f"place {m['at']}, expected [672, 504]")
say(v.hc('activewindow').get('class')=='foot',f"the terminal keeps the keyboard ({v.hc('activewindow').get('title')})")
say(win(MT)['workspace']['name']=='special:minimized','main window parked'); shot('open')
v.h("hyprctl dispatch 'hl.dsp.focus({ workspace = \"2\" })'"); time.sleep(2); m=win(PT); say(m['workspace']['name']=='2','comes along to workspace 2'); 
v.h("hyprctl dispatch 'hl.dsp.focus({ workspace = \"1\" })'"); time.sleep(1.5)
v.h("hyprctl dispatch 'hl.dsp.window.fullscreen({ window = \"class:foot\" })'"); time.sleep(2.5); print('fullscreen:',[short(c) for c in clients()]); shot('fullscreen')
# drag by the picture (the app's own drag area)
m=win(PT); x,y=m['at'][0]+50,m['at'][1]+50; v.move(x,y); time.sleep(1); v.btn(True); time.sleep(.4); v.path((x,y),(x-200,y-150)); time.sleep(.5); v.btn(False); time.sleep(2); n=win(PT)
say(abs(n['at'][0]-m['at'][0]+200)<8 and abs(n['at'][1]-m['at'][1]+150)<8,f"drag by the picture -200 -150: {n['at'][0]-m['at'][0]} {n['at'][1]-m['at'][1]}")
# wheel beside the buttons
x,y=n['at'][0]+n['size'][0]-20,n['at'][1]+22; v.move(x,y); time.sleep(1)
for i in range(2): v.wheel(); time.sleep(.3)
time.sleep(1.5); l=log(); say('wheel' in l,'wheel arrives: '+' '.join(q for q in l.splitlines() if 'wheel' in q))
# Super + left, Super + right
m=win(PT); x,y=m['at'][0]+300,m['at'][1]+20; v.move(x,y); v.key('meta_l',True); time.sleep(.3); v.btn(True); time.sleep(.3); v.path((x,y),(x+80,y+60)); v.btn(False); v.key('meta_l',False); time.sleep(1.5); n=win(PT); say(n['at']!=m['at'] and n['size']==m['size'],f"Super+left moves it by {n['at'][0]-m['at'][0]} {n['at'][1]-m['at'][1]}")
m=n; x,y=m['at'][0]+m['size'][0]-20,m['at'][1]+m['size'][1]-20; v.move(x,y); v.key('meta_l',True); time.sleep(.3); v.btn(True,'right'); time.sleep(.3); v.path((x,y),(x+60,y+40)); v.btn(False,'right'); v.key('meta_l',False); time.sleep(2); n=win(PT); say(n['size'][0]>m['size'][0] and n['size'][1]>m['size'][1],f"Super+right resizes {m['size']} -> {n['size']}")
# own edge
m=n; x,y=m['at'][0]+m['size'][0]-1,m['at'][1]+m['size'][1]-1; v.move(x,y); time.sleep(1); v.btn(True); time.sleep(.3); v.path((x,y),(x+50,y+30)); v.btn(False); time.sleep(2); n=win(PT); say(n['size'][0]>m['size'][0],f"resizes at its own edge {m['size']} -> {n['size']}")
shot('resized'); print(log()[-900:])
json.dump(bad,open('/tmp/hyprbad','w')); print(bad,'failed so far')
