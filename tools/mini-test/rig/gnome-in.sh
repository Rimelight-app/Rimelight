#!/bin/bash
# inside the chroot: system bus + login service + shell, then $INNER
export XDG_RUNTIME_DIR=/tmp/run-$$; mkdir -p -m 700 $XDG_RUNTIME_DIR; mkdir -p /run/dbus; rm -f /run/dbus/pid
cat > /tmp/sys.conf <<X
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>system</type><listen>unix:path=/run/dbus/system_bus_socket</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/><allow user="*"/></policy></busconfig>
X
mkdir -p /tmp/.X11-unix; chmod 1777 /tmp/.X11-unix /tmp
[ -s /etc/machine-id ] || dbus-uuidgen > /etc/machine-id
pkill -F /tmp/sysbus.pid 2>/dev/null; dbus-daemon --config-file=/tmp/sys.conf --fork --print-pid > /tmp/sysbus.pid 2>/dev/null
python3 -m dbusmock --system --template logind >/tmp/logind.log 2>&1 & L=$!
sleep 1.5
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_DESKTOP=gnome LIBGL_ALWAYS_SOFTWARE=1
dbus-run-session -- bash -c '
gsettings set org.gnome.desktop.interface enable-hot-corners false 2>/dev/null
gsettings set org.gnome.shell welcome-dialog-last-shown-version 999 2>/dev/null
gsettings set org.gnome.mutter experimental-features "[\"scale-monitor-framebuffer\"]" 2>/dev/null
gnome-shell --headless --wayland --unsafe-mode --virtual-monitor 1920x1080 --wayland-display=wayland-9 > /tmp/shell.log 2>&1 & S=$!
for i in $(seq 1 60); do gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "1" 2>/dev/null | grep -q true && break; sleep .5; done
export WAYLAND_DISPLAY=wayland-9; export DISPLAY=$(grep -oE "display .?:[0-9]+" /tmp/shell.log | grep -oE ":[0-9]+" | head -1)
export XAUTHORITY=$(ls $XDG_RUNTIME_DIR/.mutter-Xwaylandauth.* 2>/dev/null | head -1)
bash $INNER; kill $S; wait $S 2>/dev/null'
kill $L; pkill -F /tmp/sysbus.pid
