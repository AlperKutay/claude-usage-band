#!/usr/bin/env python3
"""Installs (or removes) the usage-band mod for Claude Code.

    python3 install.py              install or update
    python3 install.py --uninstall  remove it again

Install copies ./usage-band to <config>/mods/usage-band, where <config> is
$CLAUDE_CONFIG_DIR or ~/.claude, and adds two values to the "env" block of
<config>/settings.json: CLAUDE_CODE_PLUGIN_DIRS (the mod's folder, appended
when the key already lists others) and CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1.
Nothing else in settings.json changes; a backup is written next to it first.

macOS, Linux and Windows; Python 3.8 or newer.
"""

import json
import os
import shutil
import subprocess
import sys
import time

NAME = "usage-band"
DIRS = "CLAUDE_CODE_PLUGIN_DIRS"
HOOKS = "CLAUDE_CODE_ENABLE_FUNCTION_HOOKS"


def config_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def load_settings(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as handle:
        text = handle.read()
    if not text.strip():
        return {}
    try:
        settings = json.loads(text)
    except ValueError as error:
        sys.exit(f"{path} is not valid JSON ({error}); fix it first, nothing was changed.")
    if not isinstance(settings, dict):
        sys.exit(f"{path} does not hold a JSON object; nothing was changed.")
    return settings


def save_settings(path, settings):
    if os.path.exists(path):
        stem = f"{path}.bak-{NAME}-{time.strftime('%Y%m%d-%H%M%S')}"
        backup, count = stem, 1
        while os.path.exists(backup):  # never overwrite an earlier backup
            count += 1
            backup = f"{stem}-{count}"
        shutil.copy2(path, backup)
        print(f"  backup:   {backup}")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    partial = f"{path}.{os.getpid()}.tmp"
    with open(partial, "w", encoding="utf-8") as handle:
        json.dump(settings, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    os.replace(partial, path)


def listed(value):
    return [part for part in (value or "").split(os.pathsep) if part]


def install(here, config):
    source = os.path.join(here, NAME)
    target = os.path.join(config, "mods", NAME)
    if not os.path.isfile(os.path.join(source, ".claude-plugin", "plugin.json")):
        sys.exit(f"{source} is not the mod folder; run this from the downloaded repository.")

    # Read the settings first: a file that does not parse stops before any change.
    path = os.path.join(config, "settings.json")
    settings = load_settings(path)
    env = settings.setdefault("env", {})
    if not isinstance(env, dict):
        sys.exit(f'"env" in {path} is not an object; nothing was changed.')

    if os.path.exists(target):
        shutil.rmtree(target)
    shutil.copytree(source, target, ignore=shutil.ignore_patterns("__pycache__"))
    print(f"  mod:      {target}")

    dirs = listed(env.get(DIRS))
    changed = False
    if target not in dirs:
        env[DIRS] = os.pathsep.join(dirs + [target])
        changed = True
    if env.get(HOOKS) != "1":
        env[HOOKS] = "1"
        changed = True
    if changed:
        save_settings(path, settings)
        print(f"  settings: {path} ({DIRS}, {HOOKS})")
    else:
        print(f"  settings: {path} already set")

    # The script the band runs every 30 s: check it runs on this machine.
    script = os.path.join(target, "scripts", "usage.py")
    ran = subprocess.run(
        [sys.executable, script, "install-check"], capture_output=True, text=True, timeout=120
    )
    if ran.returncode == 0:
        day = json.loads(ran.stdout)["day"]
        print(f"  check:    usage.py runs; last 24 h ${day['costUsd']:.2f} over {day['requests']} requests")
    else:
        print(f"  check:    usage.py failed here: {ran.stderr.strip()[:300]}")

    print("\nDone. Start a new Claude Code session and type /usage-bands")


def uninstall(config):
    target = os.path.join(config, "mods", NAME)
    if os.path.exists(target):
        shutil.rmtree(target)
        print(f"  removed:  {target}")
    path = os.path.join(config, "settings.json")
    settings = load_settings(path)
    env = settings.get("env")
    if isinstance(env, dict) and DIRS in env:
        dirs = [part for part in listed(env[DIRS]) if part != target]
        if dirs:
            env[DIRS] = os.pathsep.join(dirs)
        else:
            del env[DIRS]
        save_settings(path, settings)
        print(f"  settings: {DIRS} no longer lists it ({HOOKS} left as is)")
    cache = os.path.join(
        os.environ.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache"),
        f"{NAME}.json",
    )
    if os.path.exists(cache):
        os.remove(cache)
        print(f"  removed:  {cache}")
    print("\nDone. New Claude Code sessions start without the band.")


def main():
    if sys.version_info < (3, 8):
        sys.exit("Python 3.8 or newer is needed.")
    here = os.path.dirname(os.path.abspath(__file__))
    config = config_dir()
    if "--uninstall" in sys.argv[1:]:
        print(f"Removing {NAME} from {config}")
        uninstall(config)
    else:
        print(f"Installing {NAME} into {config}")
        install(here, config)


if __name__ == "__main__":
    main()
