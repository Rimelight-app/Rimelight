"""Stand-in for the desktop's sleep-inhibit services on the session bus.

Chromium (Electron's powerSaveBlocker, and Chromium's own wake lock while
audible media plays) asks the session bus to keep the computer awake
(services/device/wake_lock/power_save_blocker/power_save_blocker_linux.cc):
first org.gnome.SessionManager.Inhibit (GNOME), and when that service isn't
there, org.freedesktop.PowerManagement.Inhibit (KDE and others) for system
sleep, or org.freedesktop.ScreenSaver.Inhibit for display sleep. This stub
owns those names, answers like the real services and logs every call as a
JSON line, so the tests can see when Rimelight holds or releases a blocker.

Usage (inside dbus-run-session): python3 inhibit-stub.py <log file> [gnome|kde]
  gnome: org.gnome.SessionManager (+ the freedesktop ones, unused then)
  kde:   only org.freedesktop.PowerManagement and org.freedesktop.ScreenSaver
Needs PyGObject (Fedora: python3-gobject, Debian/Ubuntu: python3-gi).
"""
import itertools, json, sys, time
import gi
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

log_path = sys.argv[1]
mode = sys.argv[2] if len(sys.argv) > 2 else "gnome"
cookies = itertools.count(1001)
log = open(log_path, "a", buffering=1)

SERVICES = [
    ("org.gnome.SessionManager", "/org/gnome/SessionManager", """
<node><interface name="org.gnome.SessionManager">
  <method name="Inhibit"><arg type="s" direction="in"/><arg type="u" direction="in"/>
    <arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="u" direction="out"/></method>
  <method name="Uninhibit"><arg type="u" direction="in"/></method>
</interface></node>"""),
    ("org.freedesktop.PowerManagement", "/org/freedesktop/PowerManagement/Inhibit", """
<node><interface name="org.freedesktop.PowerManagement.Inhibit">
  <method name="Inhibit"><arg type="s" direction="in"/><arg type="s" direction="in"/>
    <arg type="u" direction="out"/></method>
  <method name="UnInhibit"><arg type="u" direction="in"/></method>
</interface></node>"""),
    ("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver", """
<node><interface name="org.freedesktop.ScreenSaver">
  <method name="Inhibit"><arg type="s" direction="in"/><arg type="s" direction="in"/>
    <arg type="u" direction="out"/></method>
  <method name="UnInhibit"><arg type="u" direction="in"/></method>
</interface></node>"""),
]


def write(**entry):
    entry["t"] = time.time()
    log.write(json.dumps(entry) + "\n")


def on_call(conn, sender, path, iface, method, params, invocation):
    args = params.unpack()
    if method == "Inhibit":
        cookie = next(cookies)
        write(api=iface, method=method, args=list(args), cookie=cookie, sender=sender)
        invocation.return_value(GLib.Variant("(u)", (cookie,)))
    else:
        write(api=iface, method=method, cookie=args[0], sender=sender)
        invocation.return_value(None)


owned = []


def on_bus(conn, _name):
    for name, path, xml in SERVICES:
        if mode == "kde" and name == "org.gnome.SessionManager":
            continue
        info = Gio.DBusNodeInfo.new_for_xml(xml).interfaces[0]
        conn.register_object(path, info, on_call, None, None)
        owned.append(Gio.bus_own_name_on_connection(conn, name, Gio.BusNameOwnerFlags.NONE, None, None))
    write(api="stub", method="ready", mode=mode)
    print("ready", flush=True)


Gio.bus_get(Gio.BusType.SESSION, None, lambda _s, res: on_bus(Gio.bus_get_finish(res), None))
GLib.MainLoop().run()
