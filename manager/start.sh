#!/bin/sh
# Starts the SonicRetroARCH arcade manager on Mac and Linux.
cd "$(dirname "$0")" || exit 1
for py in python3 python; do
  if "$py" -c 'import sys; sys.exit(sys.version_info < (3, 8))' 2>/dev/null; then
    exec "$py" server.py "$@"
  fi
done
echo "Python 3.8 or newer is needed. Get it from https://www.python.org/downloads/ or your package manager."
exit 1
