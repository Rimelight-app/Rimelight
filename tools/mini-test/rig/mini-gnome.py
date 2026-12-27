import dbus, json, os, subprocess, time, sys
SCALE=float(os.environ['SCALE']); SUITE=os.environ['SUITE']; O='/home/claude/out/gnome'; os.makedirs(O,exist_ok=True)
bus=dbus.SessionBus(); shell=dbus.Interface(bus.get_object('org.gnome.Shell','/org/gnome/Shell'),'org.gnome.Shell')
def ev(js):
    ok,r=shell.Eval(js)
    if not ok: raise Exception(r)
    try: return json.loads(r) if r else None
    except Exception: return r
bad=0
def say(ok,t):
    global bad
    if not ok: bad+=1
    print(('ok    ' if ok else 'FAIL  ')+t,flush=True)
if SCALE!=1:
    dc=dbus.Interface(bus.get_object('org.gnome.Mutter.DisplayConfig','/org/gnome/Mutter/DisplayConfig'),'org.gnome.Mutter.DisplayConfig')
    serial,mons,logical,props=dc.GetCurrentState()
    m=mons[0]; mode=m[1][0]; s=min(mode[5],key=lambda v:abs(v-SCALE))
    dc.ApplyMonitorsConfig(dbus.UInt32(serial),dbus.UInt32(1),dbus.Array([(dbus.Int32(0),dbus.Int32(0),dbus.Double(s),dbus.UInt32(0),True,dbus.Array([(m[0][0],mode[0],dbus.Dictionary({},signature='sv'))],signature='(ssa{sv})'))],signature='(iiduba(ssa{sv}))'),dbus.Dictionary({},signature='sv'))
    time.sleep(1.5)
ev("""global._c=imports.gi.Clutter; global._g=imports.gi.GLib; global._p=(global.stage.context?global.stage.context.get_backend():global._c.get_default_backend()).get_default_seat().create_virtual_device(global._c.InputDeviceType.POINTER_DEVICE);
global._k=(global.stage.context?global.stage.context.get_backend():global._c.get_default_backend()).get_default_seat().create_virtual_device(global._c.InputDeviceType.KEYBOARD_DEVICE);
global._m=(x,y)=>global._p.notify_absolute_motion(global._g.get_monotonic_time(),x,y);
global._b=(d)=>global._p.notify_button(global._g.get_monotonic_time(),1,d?1:0);
global._s=(d)=>global._p.notify_discrete_scroll(global._g.get_monotonic_time(),d?1:0,1);
global._path=(x0,y0,x1,y1,n)=>{let i=0;global._busy=true;global._g.timeout_add(0,8,()=>{i++;global._m(x0+(x1-x0)*i/n,y0+(y1-y0)*i/n);if(i>=n){global._busy=false;return false}return true})}; 1""")
def move(x,y): ev(f'global._m({x},{y});1'); time.sleep(.15)
def btn(d): ev(f'global._b({"true" if d else "false"});1'); time.sleep(.08)
def path(a,b,n=60):
    ev(f'global._path({a[0]},{a[1]},{b[0]},{b[1]},{n});1')
    while ev('global._busy'): time.sleep(.05)
    time.sleep(.15)
def wins(): return ev("""global.get_window_actors().map(a=>a.meta_window).map(w=>{let r=w.get_frame_rect();return {t:w.get_title(),x:r.x,y:r.y,w:r.width,h:r.height,above:w.is_above(),all:w.is_on_all_workspaces(),min:w.minimized,focus:w.has_focus(),cls:w.get_wm_class(),full:w.is_fullscreen(),x11:w.get_client_type()==1,hid:w.is_skip_taskbar()}})""")
def mini(): return next((w for w in wins() if w['t']=='Rimelight Mini Player'),None)
def mainw(): return next((w for w in wins() if w['t']=='Rimelight Mini Test'),None)
def shot(n):
    f=f'{O}/{SUITE}-{SCALE}-{n}.png'
    try: dbus.Interface(bus.get_object('org.gnome.Shell.Screenshot','/org/gnome/Shell/Screenshot'),'org.gnome.Shell.Screenshot').Screenshot(False,False,f)
    except Exception as e: print('no picture',str(e)[:120])
for i in range(10):
    move(600+i,500)
    if not ev("const M=0; imports.gi.Shell.Global.get().stage?1:0"): pass
try: ev("(async()=>{const M=await import('resource:///org/gnome/shell/ui/main.js');M.overview.hide();M.layoutManager.hotCorners.forEach(c=>c&&c.setBarrierSize(0))})();1")
except Exception as e: print('overview',e)
time.sleep(1)
app='/home/claude/rl/a/tools/mini-test/dist/linux-unpacked/rimelight-mini-test'
env=dict(os.environ); env['MINI_TEST_AUTO']='6000'
log=open(f'{O}/{SUITE}-{SCALE}.log','w')
args=[app,'--no-sandbox']+os.environ.get('APP_ARGS','').split()
p=subprocess.Popen(args,env=env,stdout=log,stderr=subprocess.STDOUT)
time.sleep(3); ev("global.get_window_actors().map(a=>a.meta_window).find(w=>w.get_title()=='Rimelight Mini Test').move_frame(true,77,99);1"); time.sleep(.3); M0=mainw(); print('main:',M0)
term=subprocess.Popen(['foot','--fullscreen','-T','Fullscreen app','sh','-c','sleep 999'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
for i in range(60):
    time.sleep(.25)
    if mini(): break
time.sleep(2.5)
m=mini(); print('mini:',m); say(bool(m),'opens')
if not m:
    print(open(log.name).read()[-1500:]); p.kill(); term.kill(); sys.exit(1)
order=[w['t'] for w in wins()]; print('from below to above:',order)
say(m['above'],'on top'); say(order.index('Rimelight Mini Player')>order.index('Fullscreen app') if 'Fullscreen app' in order else False,'above the fullscreen app')
say(m['all'],'on all workspaces'); f=next((w for w in wins() if w['focus']),None); say(bool(f) and f['t']=='Fullscreen app',f"the other app keeps the keyboard ({f and f['t']})")
say(mainw()['min'],'main window minimized'); say((m['w'],m['h'])==(340,124),f"size {m['w']}x{m['h']}")
shot('open')
m=mini(); say(m['hid'],'not in Alt+Tab')
ev("import('resource:///org/gnome/shell/ui/main.js').then(M=>{global._M=M});1"); time.sleep(.3)
say(ev('global._M.messageTray.getSources().length')==0,'GNOME announces nothing')
W=ev('[global.screen_width,global.screen_height]')
x,y=m['x']+60,m['y']+50; move(x,y); btn(1); path((x,y),(x-400,y-250)); btn(0); time.sleep(.6); n=mini()
say(abs(n['x']-m['x']+400)<=20 and abs(n['y']-m['y']+250)<=20 and n['w']==m['w'] and n['h']==m['h'],f"dragging follows (-400 -250): {n['x']-m['x']} {n['y']-m['y']}, size {n['w']}x{n['h']}")
x,y=n['x']+60,n['y']+50; move(x,y); btn(1); area=ev('const w=global.workspace_manager.get_active_workspace().get_work_area_for_monitor(0);[w.x,w.y,w.width,w.height]'); path((x,y),(area[0]+80,area[1]+70)); btn(0); time.sleep(.6); n=mini()
say(abs(n['x']-area[0]-12)<=1 and abs(n['y']-area[1]-12)<=1,f"snaps: {n['x']},{n['y']} (free area {area})")
move(n['x']+60,n['y']+50); ev('global._s(1);1'); time.sleep(.15); ev('global._s(1);1'); time.sleep(.15); ev('global._s(1);1'); time.sleep(.7)
c=(n['x']+n['w']+3,n['y']+n['h']+3); move(*c); btn(1); path(c,(c[0]+120,c[1]+90),30); btn(0); time.sleep(.8); r=mini()
say(abs(r['w']-n['w']-120)<=3 and abs(r['h']-n['h']-90)<=3 and r['x']==n['x'],f"resizes at the corner by 120x90: {r['w']}x{r['h']} at {r['x']},{r['y']}")
shot('resized')
x,y=r['x']+60,r['y']+60; move(x,y); btn(1); path((x,y),(x+300,y+300)); btn(0); time.sleep(.6); q=mini()
say(q['w']==r['w'] and q['h']==r['h'],f"size after another drag {q['w']}x{q['h']}")
term.kill(); time.sleep(.5)
move(q['x']+60,q['y']+60)
for i in range(2): btn(1); btn(0)
time.sleep(2.5); w=mainw(); say(mini() is None,'double-click closes it'); say(w and not w['min'] and w['focus'],f'main window back with the keyboard {w}')
say(w and (w['x'],w['y'],w['w'],w['h'])==(M0['x'],M0['y'],M0['w'],M0['h']),f"at the same place, same size {w['x']},{w['y']} {w['w']}x{w['h']}")
say(subprocess.run(['pgrep','-fc','mini-helper'],capture_output=True,text=True).stdout.strip()=='0','no helper left')
p.terminate(); time.sleep(.5); log.close()
t=open(log.name).read(); print('\n'.join(l for l in t.splitlines() if l.startswith('[seen]'))); say('wheel 50' in t,'the wheel arrives (the first step after entering is lost: three steps, two counted)')
print(f'{SUITE} {SCALE}: {bad} failed')
