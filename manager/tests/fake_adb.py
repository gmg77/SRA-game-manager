"""Stands in for adb in the tests: a folder (FAKE_ADB_ROOT) is the stick of a cabinet. Its commands run in sh, as on the cabinet.

Files beside that folder: state.txt (what "adb devices" says, "device" without it), front.txt (the app in front), log.txt (what was started).
"""
import os
import shutil
import subprocess
import sys

ROOT = os.environ["FAKE_ADB_ROOT"].replace("\\", "/")
BESIDE = os.path.dirname(ROOT)
STICK = "/storage/ABCD-1234"


def beside(name, default):
    try:
        with open(os.path.join(BESIDE, name), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return default


def main(args):
    if args[:1] == ["-s"]:
        args = args[2:]
    if args[0] == "start-server":
        return 0
    if args[0] == "devices":
        state = beside("state.txt", "device")
        print("List of devices attached\n" + (f"FAKE123\t{state}\n" if state != "none" else ""))
        return 0
    if args[0] == "push":
        to = args[-1].replace(STICK, ROOT)
        for path in args[1:-1]:
            shutil.copy(path, to)
        # A cable that loses something: the copy must be noticed. cut.txt names the file that is cut short.
        if name := beside("cut.txt", ""):
            with open(os.path.join(to, name), "r+b") as f:
                f.truncate(3)
        return 0
    if args[0] == "pull":
        if not os.path.exists(args[1].replace(STICK, ROOT)):
            return 1
        shutil.copytree(args[1].replace(STICK, ROOT), args[2])
        return 0
    if args[0] not in ("shell", "exec-out"):
        return 1
    log = f"{BESIDE}/log.txt"
    line = (f"dumpsys() {{ echo mCurrentFocus={beside('front.txt', 'org.pegasus_frontend.android')}; }}; am() {{ echo \"am $*\" >> '{log}'; }}; sync() {{ :; }}; sleep() {{ :; }}; "
            + args[1].replace("/storage/*-*", f"'{ROOT}'").replace(STICK, ROOT))
    out = subprocess.run([shutil.which("sh") or "C:/Program Files/Git/bin/sh.exe", "-c", line], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE).stdout
    sys.stdout.buffer.write(out if args[0] == "exec-out" else out.replace(ROOT.encode(), STICK.encode()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
