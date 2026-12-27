#!/bin/bash
# mini-x11.sh: the test program under openbox, used with a pointer from outside
cd /home/claude/rl/a; EL=node_modules/electron/dist/electron; O=/home/claude/out/x11; mkdir -p $O
(openbox >/dev/null 2>&1 &); sleep 1
unset WAYLAND_DISPLAY; export MINI_TEST_AUTO=800
xterm -geometry 80x24+100+100 >/dev/null 2>&1 &
$EL tools/mini-test --no-sandbox > $O/log 2>&1 & P=$!
sleep 7
M=$(xdotool search --name '^Rimelight Mini Player$' | tail -1)
geo() { xwininfo -id $M | awk '/Absolute upper-left X/{x=$4}/Absolute upper-left Y/{y=$4}/Width/{w=$2}/Height/{h=$2}END{print x,y,w,h}'; }
echo "opened at: $(geo)"; xprop -id $M _NET_WM_STATE _NET_WM_DESKTOP WM_CLASS | cat
echo "main: $(xprop -id $(xdotool search --name '^Rimelight Mini Test$' | tail -1) _NET_WM_STATE)"
read x y w h < <(geo)
xdotool mousemove $((x+60)) $((y+50)); sleep .3; xdotool click 5; xdotool click 5; sleep .5
xdotool mousedown 1; for i in $(seq 1 60); do xdotool mousemove_relative -- -8 -5; sleep .008; done; xdotool mouseup 1; sleep .6
echo "dragged by -480 -300: $(geo)"
read x y w h < <(geo); xdotool mousemove $((x+60)) $((y+50)) mousedown 1; for i in $(seq 1 60); do xdotool mousemove_relative -- 8 8; sleep .005; done; xdotool mousemove 1900 1070; sleep .2; xdotool mousemove $((1920-340+60-15)) $((1080-124+50-15)); sleep .2; xdotool mouseup 1; sleep .5
echo "snapped: $(geo)   (expected 1568 944)"
import -window root $O/a.png 2>/dev/null || ffmpeg -loglevel error -y -f x11grab -video_size 1920x1080 -i $DISPLAY -frames:v 1 $O/a.png
read x y w h < <(geo); xdotool mousemove $((x+60)) $((y+50)) click --repeat 2 --delay 60 1; sleep 1.5
echo "after double-click, mini windows: $(xdotool search --onlyvisible --name '^Rimelight Mini Player$' | wc -l), main: $(xprop -id $(xdotool search --name '^Rimelight Mini Test$' | tail -1) _NET_WM_STATE)"
kill $P; sleep 1; cat $O/log | grep -v ERROR
