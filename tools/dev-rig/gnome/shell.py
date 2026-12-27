# Talks to GNOME Shell for session.mjs: one JSON line in, one out.
import json
import sys
import time

import dbus

bus = dbus.SessionBus()
shell = dbus.Interface(bus.get_object('org.gnome.Shell', '/org/gnome/Shell'), 'org.gnome.Shell')


def evaluate(js):
    ok, answer = shell.Eval(js)
    if not ok:
        raise RuntimeError(answer)
    try:
        return json.loads(answer) if answer else None
    except ValueError:
        return str(answer)


def scale(to):
    config = dbus.Interface(
        bus.get_object('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig'),
        'org.gnome.Mutter.DisplayConfig',
    )
    serial, monitors, _, _ = config.GetCurrentState()
    name, mode = monitors[0][0][0], monitors[0][1][0]
    best = min(mode[5], key=lambda v: abs(v - to))
    screen = dbus.Array(
        [(name, mode[0], dbus.Dictionary({}, signature='sv'))], signature='(ssa{sv})'
    )
    config.ApplyMonitorsConfig(
        dbus.UInt32(serial),
        dbus.UInt32(1),
        dbus.Array(
            [(dbus.Int32(0), dbus.Int32(0), dbus.Double(best), dbus.UInt32(0), True, screen)],
            signature='(iiduba(ssa{sv}))',
        ),
        dbus.Dictionary({}, signature='sv'),
    )
    time.sleep(1.5)
    return float(best)


def picture(file):
    dbus.Interface(
        bus.get_object('org.gnome.Shell.Screenshot', '/org/gnome/Shell/Screenshot'),
        'org.gnome.Shell.Screenshot',
    ).Screenshot(False, False, file)
    return True


for line in sys.stdin:
    what, value = json.loads(line)
    try:
        answer = {'ok': {'eval': evaluate, 'scale': scale, 'picture': picture}[what](value)}
    except Exception as e:  # noqa: BLE001
        answer = {'error': str(e)[:500]}
    print(json.dumps(answer), flush=True)
