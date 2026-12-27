import socket,json,time,re,sys
class VM:
    def __init__(s):
        s.c=socket.socket(socket.AF_UNIX); s.c.connect('/home/claude/vm/cmd.sock'); s.q=socket.socket(socket.AF_UNIX); s.q.connect('/home/claude/vm/qmp.sock'); s.qf=s.q.makefile('rw'); s.qf.readline(); s.qmp('qmp_capabilities')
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
if __name__=='__main__':
    v=VM(); print(v.cmd(sys.argv[1],float(sys.argv[2]) if len(sys.argv)>2 else 60))
