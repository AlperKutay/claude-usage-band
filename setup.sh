#!/bin/sh
# Installs the usage-band mod for Claude Code on macOS or Linux.
#   sh setup.sh               install or update
#   sh setup.sh --uninstall   remove it
# The work is done by install.py; this only finds a Python 3.8+ to run it.
here=$(cd "$(dirname "$0")" && pwd)
for py in python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3 python; do
  if command -v "$py" >/dev/null 2>&1 &&
    "$py" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null; then
    exec "$py" "$here/install.py" "$@"
  fi
done
echo "Python 3.8 or newer was not found. Install Python 3, or follow the manual steps in README.md." >&2
exit 1
