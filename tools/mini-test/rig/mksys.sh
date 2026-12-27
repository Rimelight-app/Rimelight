#!/bin/bash
# mksys.sh <suite> <extra packages>: a small Ubuntu with a desktop to test in
s=$1; shift; D=/home/claude/sys/$s
cat > /tmp/apt-$s.sh <<X
X
debootstrap --variant=minbase --components=main,universe $s $D http://archive.ubuntu.com/ubuntu/ || exit 1
cp /etc/resolv.conf $D/etc/resolv.conf
echo 'APT::Install-Recommends "false"; APT::Sandbox::User "root";' > $D/etc/apt/apt.conf.d/99x
printf '#!/bin/sh\nexit 101\n' > $D/usr/sbin/policy-rc.d; chmod +x $D/usr/sbin/policy-rc.d
mount -t proc proc $D/proc 2>/dev/null; mount --bind /dev $D/dev 2>/dev/null
chroot $D env DEBIAN_FRONTEND=noninteractive apt-get update -qq
chroot $D env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq gnome-shell xwayland dbus-x11 python3-dbusmock libnss3 libgtk-3-0t64 libgl1-mesa-dri libgbm1 libasound2t64 x11-utils xdotool fonts-dejavu-core "$@"
chroot $D env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq foot
echo "EXIT $?"
