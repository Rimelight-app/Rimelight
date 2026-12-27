src=open('/home/claude/bin/mini-hypr.py').read(); a=src.index("v.cmd(\"printf"); b=src.index("v.h('pkill -f"); src=src[:a]
exec(src)
m=win(PT); print(short(m))
for d in (4,7,-2,-5,-9):
    m=win(PT); x,y=m['at'][0]+m['size'][0]-d,m['at'][1]+m['size'][1]-d; v.move(x,y); time.sleep(1); v.btn(True); time.sleep(.4); v.path((x,y),(x+40,y+25)); time.sleep(.3); v.btn(False); time.sleep(1.5); n=win(PT); print('edge, inside by',d,m['size'],n['size'],m['at'],n['at'])
# pin off: click the button "On top"
def click(dx,dy):
    m=win(PT); v.move(m['at'][0]+dx,m['at'][1]+dy); time.sleep(1); v.btn(True); time.sleep(.1); v.btn(False); time.sleep(3)
m=win(PT); print('size now',m['size'])
v.h("hyprctl dispatch 'hl.dsp.window.resize({ window = \"title:^Rimelight Mini Player$\", x = 340, y = 124 })'"); time.sleep(2); m=win(PT); print(m['size'])
click(215,79); p=win(PT); say(not p['pinned'],f"pin off: {p['pinned']}")
v.h("hyprctl dispatch 'hl.dsp.focus({ workspace = \"3\" })'"); time.sleep(2); say(win(PT)['workspace']['name']=='1','stays behind on workspace 1')
v.h("hyprctl dispatch 'hl.dsp.focus({ workspace = \"1\" })'"); time.sleep(2); click(215,79); say(win(PT)['pinned'],'pin on again')
v.h("hyprctl dispatch 'hl.dsp.focus({ workspace = \"3\" })'"); time.sleep(2); say(win(PT)['workspace']['name']=='3','comes along again'); shot('ws3')
click(285,79); time.sleep(3); say(win(PT) is None,'Back closes it'); w=win(MT); say(w['workspace']['name']=='1',f"main window on its workspace {w['workspace']['name']}"); say(v.hc('activewindow').get('title')==MT,'with the keyboard'); say(v.hc('activeworkspace').get('name')=='1','shown'); shot('back')
print(log()[-1100:]); print(bad,'failed')
