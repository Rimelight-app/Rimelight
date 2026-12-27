#!/bin/bash
# Inside the small system (run.sh): a system bus that allows everything, a
# login service (GNOME 50 and newer don't start without), the shell, $SCRIPT.
export XDG_RUNTIME_DIR=/tmp/run-$$
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
mkdir -p /run/dbus /tmp/.X11-unix
rm -f /run/dbus/pid
chmod 1777 /tmp/.X11-unix /tmp
[ -s /etc/machine-id ] || dbus-uuidgen > /etc/machine-id
cat > /tmp/system-bus.conf <<X
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>system</type><listen>unix:path=/run/dbus/system_bus_socket</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/><allow user="*"/></policy></busconfig>
X
dbus-daemon --config-file=/tmp/system-bus.conf --fork --print-pid > /tmp/system-bus.pid 2>/dev/null
bus=$(cat /tmp/system-bus.pid)
python3 -m dbusmock --system --template logind > /tmp/logind.log 2>&1 &
login=$!
sleep 1.5
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_DESKTOP=gnome LIBGL_ALWAYS_SOFTWARE=1
dbus-run-session -- bash -c '
gsettings set org.gnome.desktop.interface enable-hot-corners false
gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
gsettings set org.gnome.mutter experimental-features "[\"scale-monitor-framebuffer\"]"
gnome-shell --headless --wayland --unsafe-mode --virtual-monitor 1920x1080 --wayland-display=wayland-9 > /tmp/shell.log 2>&1 &
shell=$!
for i in $(seq 1 120); do
  gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval 1 2>/dev/null | grep -q true && break
  sleep .5
done
export WAYLAND_DISPLAY=wayland-9
export DISPLAY=$(grep -oE "display .?:[0-9]+" /tmp/shell.log | grep -oE ":[0-9]+" | head -1)
export XAUTHORITY=$(ls "$XDG_RUNTIME_DIR"/.mutter-Xwaylandauth.* 2>/dev/null | head -1)
# After a real sign-in the keyring is open. Here it would ask for a password in
# a window that covers everything (seen on Fedora 44, whose keyring is there).
if command -v gnome-keyring-daemon > /dev/null; then
  echo -n password | gnome-keyring-daemon --unlock --components=secrets > /dev/null 2>&1
  sleep 1
fi
cd "$(dirname "$SCRIPT")" && node "$SCRIPT"
code=$?
kill $shell
wait $shell 2>/dev/null
exit $code'
code=$?
kill $login "$bus"
exit $code
