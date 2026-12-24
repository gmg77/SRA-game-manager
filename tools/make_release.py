"""Makes the ready-to-run zip for a release: python tools/make_release.py <version>   (on Windows, from a clean checkout)

The zip holds the files of the last commit (never what else is in this folder) and, for Windows, a small copy of the Python that runs
this script, so nothing has to be installed. Mac and Linux use their own Python 3.
Before a release, renew the list of game info with tools/make_launchbox.py and commit it.
"""
import io
import os
import subprocess
import sys
import tarfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOP = "SonicRetroARCH"
LEFT_OUT = ("manager/tests/", "tools/", ".git")
# What server.py needs of Python besides the standard library itself.
PARTS = ("_ctypes _socket _ssl _hashlib _queue _bz2 _lzma _elementtree _overlapped _asyncio _uuid _wmi pyexpat select unicodedata").split()
# Parts of the standard library a server never uses.
NOT_NEEDED = ("test/", "idlelib/", "tkinter/", "turtledemo/", "ensurepip/", "venv/", "site-packages/", "lib2to3/", "pydoc_data/", "sqlite3/", "turtle.py")
START = """@echo off
if not exist "%~dp0manager\\Start Arcade Manager.bat" goto unzip
call "%~dp0manager\\Start Arcade Manager.bat" %*
exit /b
:unzip
echo Unzip the whole file first: right-click it and choose "Extract All".
echo Then start this file again from the new folder.
pause
"""


def python_files():
    """(name, bytes) of a small private Python, laid out like python.org's embeddable one."""
    base, tag = sys.base_prefix, f"python{sys.version_info[0]}{sys.version_info[1]}"

    def read(*path):
        with open(os.path.join(base, *path), "rb") as f:
            return f.read()

    for name in ("python.exe", "python3.dll", f"{tag}.dll", "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE.txt"):
        yield name, read(name)
    dlls = os.path.join(base, "DLLs")
    for name in sorted(os.listdir(dlls)):
        stem, ext = os.path.splitext(name)
        if (ext == ".pyd" and stem in PARTS) or (ext == ".dll" and stem.startswith(("libcrypto", "libssl", "libffi", "zlib"))):
            yield name, read("DLLs", name)
    # This file keeps the copy apart from any other Python on the computer.
    yield f"{tag}._pth", f"{tag}.zip\r\n.\r\n".encode()
    lib, out = os.path.join(base, "Lib"), io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for folder, dirs, files in os.walk(lib):
            dirs[:] = sorted(d for d in dirs if d != "__pycache__")
            for name in sorted(files):
                rel = os.path.relpath(os.path.join(folder, name), lib).replace(os.sep, "/")
                if name.endswith(".py") and not rel.startswith(NOT_NEEDED):
                    z.write(os.path.join(folder, name), rel)
    yield f"{tag}.zip", out.getvalue()


def main():
    if len(sys.argv) != 2 or os.name != "nt":
        sys.exit(__doc__)
    git = lambda *a: subprocess.run(["git", "-C", ROOT, *a], check=True, capture_output=True).stdout
    if git("status", "--porcelain"):
        sys.exit("Commit or put away your changes first: the zip is made from the last commit.")
    os.makedirs(os.path.join(ROOT, "out"), exist_ok=True)
    path = os.path.join(ROOT, "out", f"SonicRetroARCH-{sys.argv[1]}.zip")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        def add(name, data, mode=0o644):
            info = zipfile.ZipInfo(f"{TOP}/{name}", (2026, 1, 1, 0, 0, 0))
            info.compress_type, info.create_system, info.external_attr = zipfile.ZIP_DEFLATED, 3, (0o100000 | mode) << 16
            z.writestr(info, data)

        add("Start SonicRetroARCH.bat", START.replace("\n", "\r\n"))
        with tarfile.open(fileobj=io.BytesIO(git("-c", "core.autocrlf=false", "archive", "HEAD"))) as tar:
            for m in tar:
                if m.isfile() and not m.name.startswith(LEFT_OUT):
                    add(m.name, tar.extractfile(m).read(), m.mode & 0o777)
        for name, data in python_files():
            add(f"manager/python/{name}", data)
    with zipfile.ZipFile(path) as z:
        if z.testzip():
            sys.exit("The zip is damaged.")
        print(path, f"{os.path.getsize(path) / 1e6:.1f} MB", len(z.namelist()), "files")


main()
