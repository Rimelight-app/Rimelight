# Commands, a mouse and a keyboard for the machine of vm-run.sh. For
# e2e-mini-hypr.mjs: one JSON line in, one out.
import json,os,re,socket,sys,time
DIR=os.environ.get('HYPR_VM','/var/tmp/rimelight-hyprland')
class VM:
    def __init__(s):
        s.c=socket.socket(socket.AF_UNIX); s.c.connect(os.path.join(DIR,'cmd.sock')); s.q=socket.socket(socket.AF_UNIX); s.q.connect(os.path.join(DIR,'qmp.sock')); s.qf=s.q.makefile('rw'); s.qf.readline(); s.qmp('qmp_capabilities')
    def qmp(s,ex,**a):
        s.qf.write(json.dumps({'execute':ex,**({'arguments':a} if a else {})})+'\n'); s.qf.flush()
        while True:
            r=json.loads(s.qf.readline())
            if 'return' in r or 'error' in r: return r
    def cmd(s,line,t=60):
        s.c.settimeout(t); s.c.sendall(line.replace('\n',' ').encode()+b'\n'); b=b''
        while b'<<done' not in b or not b.rstrip().endswith(b'>>'): b+=s.c.recv(65536)
        return re.sub(r'\n?<<done (\d+)>>\s*$','',b.decode(errors='replace'))
    W,H=1280,800
    def move(s,x,y,scale=1.25):
        ev=[{'type':'abs','data':{'axis':a,'value':int(v*scale/m*32767)}} for a,v,m in(('x',x,s.W),('y',y,s.H))]
        s.qmp('input-send-event',events=ev)
    def btn(s,d,b='left'): s.qmp('input-send-event',events=[{'type':'btn','data':{'down':d,'button':b}}])
    def wheel(s,down=True):
        for d in(True,False): s.qmp('input-send-event',events=[{'type':'btn','data':{'down':d,'button':'wheel-down' if down else 'wheel-up'}}])
    def key(s,k,d): s.qmp('input-send-event',events=[{'type':'key','data':{'down':d,'key':{'type':'qcode','data':k}}}])
    def path(s,a,b,n=20,dt=.05):
        for i in range(1,n+1): s.move(a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n); time.sleep(dt)
    def hc(s,what):
        t=s.cmd('export HYPRLAND_INSTANCE_SIGNATURE=$(ls /run/u/hypr | head -1); hyprctl -j '+what)
        try: return json.loads(t)
        except Exception: return t
    def h(s,line,t=60): return s.cmd('export HYPRLAND_INSTANCE_SIGNATURE=$(ls /run/u/hypr | head -1) WAYLAND_DISPLAY=wayland-1; '+line,t)
v=VM()
def f(what,a):
    if what=='h': return v.h(a,90)
    if what=='hc': return v.hc(a)
    if what=='move': v.move(*a)
    if what=='btn': v.btn(*a)
    if what=='path': v.path(*a)
    if what=='wheel': v.wheel(a)
    if what=='key': v.key(*a)
    return True
for l in sys.stdin:
    w,a=json.loads(l)
    try: r={'ok':f(w,a)}
    except Exception as e: r={'error':repr(e)}
    print(json.dumps(r),flush=True)
