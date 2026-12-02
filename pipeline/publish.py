"""Publishes the app: copies app/ (with its data) to the gh-pages branch, which GitHub Pages serves.

Run:  python pipeline/publish.py            publish the data already built
      python pipeline/publish.py --build    build the data first (python pipeline/build_data.py)
      python pipeline/publish.py --dry-run  do everything except the push

The data never enters the main branch: it changes every session and would add megabytes of history a day.
gh-pages holds a single commit, replaced on each publish. Nothing is pushed unless the data check passes,
and the check compares the build with what is online, so a bad day at a source leaves the site as it was.

Credentials: by default, whatever git already uses for the remote. For an unattended run a token can be given
without ever being written here: GITHUB_TOKEN in the environment, or RM_ENV pointing to a .env file that holds
the variable named by RM_TOKEN_VAR (default GITHUB_TOKEN). The token is handed to git through its environment,
for the push only; it is not placed on a command line, stored in a remote URL or printed.

Standard library only.
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
BRANCH = "gh-pages"
# A generated commit is not anyone's work: it carries a neutral author, so a daily publish does not paint
# the owner's contribution graph.
AUTHOR = ["-c", "user.name=publish.py", "-c", "user.email=publish@localhost"]
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)      # Windows: a scheduled run must not flash a console

sys.path.insert(0, str(ROOT / "pipeline"))
import check_data  # noqa: E402


def token():
    """The GitHub token for the push, when one was given (see the module docstring); None otherwise."""
    if os.environ.get("GITHUB_TOKEN"):
        return os.environ["GITHUB_TOKEN"]
    env_file = os.environ.get("RM_ENV")
    if not env_file:
        return None
    name = os.environ.get("RM_TOKEN_VAR", "GITHUB_TOKEN")
    with open(env_file, encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            if line.startswith(name + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    sys.exit(f"{name} is not in the file RM_ENV points to")


def push_env(secret):
    """git's environment for an authorized push: the token as a basic-auth header, and no credential helper,
    so a manager holding another account on the machine does not answer in its place."""
    header = base64.b64encode(f"x-access-token:{secret}".encode()).decode()
    return dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_CONFIG_COUNT="3",
                GIT_CONFIG_KEY_0="credential.helper", GIT_CONFIG_VALUE_0="",
                GIT_CONFIG_KEY_1="core.askPass", GIT_CONFIG_VALUE_1="",
                GIT_CONFIG_KEY_2="http.extraheader", GIT_CONFIG_VALUE_2=f"AUTHORIZATION: basic {header}")


def git(*args, cwd=ROOT, env=None, hide=()):
    r = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", creationflags=NO_WINDOW)
    if r.returncode:
        out = (r.stdout + r.stderr).strip()
        for secret in hide:
            out = out.replace(secret, "***")
        sys.exit(f"git {' '.join(args[:2])} failed:\n{out}")
    return r.stdout.strip()


def pages_url(remote):
    """https://github.com/owner/repo(.git) or git@github.com:owner/repo(.git) -> https://owner.github.io/repo/"""
    m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?/?$", remote)
    return f"https://{m.group(1).lower()}.github.io/{m.group(2)}/" if m else None


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    if "--build" in sys.argv:
        # The build's output is captured and printed here: a child started without a console does not inherit
        # a redirected stdout, and the log of an unattended run would lose the lines that say which source failed.
        r = subprocess.run([sys.executable, "-u", str(ROOT / "pipeline" / "build_data.py")], capture_output=True,
                           text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
        print((r.stdout + r.stderr).strip())
        if r.returncode:
            sys.exit("Build failed: nothing published, the site stays as it was.")

    remote = git("remote", "get-url", "origin")
    site = pages_url(remote)
    baseline = check_data.read_baseline(site + "data/universe.json") if site else None
    problems = check_data.check(baseline=baseline)
    if problems:
        print("Data check FAILED: nothing published, the site stays as it was.")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    meta = json.loads((APP / "data" / "universe.json").read_text(encoding="utf-8"))["meta"]
    source = git("rev-parse", "--short", "HEAD")
    dirty = bool(git("status", "--porcelain", "--", "app"))
    print(f"Data check passed: session {meta['price_date']}, {meta['counts']}"
          + (f"; online: session {baseline['meta']['price_date']}" if baseline else "; nothing online yet"))

    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "site"
        shutil.copytree(APP, out, ignore=shutil.ignore_patterns("data.new", "data.old"))
        (out / ".nojekyll").write_text("", encoding="utf-8")      # plain files: no Jekyll build on GitHub's side
        git("init", "-q", "-b", BRANCH, cwd=out)
        git("add", "-A", cwd=out)
        message = f"Publish: session {meta['price_date']}, app at {source}{' + local changes' if dirty else ''}"
        git(*AUTHOR, "commit", "-q", "-m", message, cwd=out)
        files = len(git("ls-files", cwd=out).splitlines())
        if dry:
            print(f"Dry run: {files} files ready ({message}); not pushed.")
            return
        secret = token()
        env = push_env(secret) if secret else None
        hide = (secret, env["GIT_CONFIG_VALUE_2"].split()[-1]) if secret else ()
        git("push", "--force", remote, f"HEAD:refs/heads/{BRANCH}", cwd=out, env=env, hide=hide)
    print(f"Published {files} files to {BRANCH}: {site or remote}")


if __name__ == "__main__":
    main()
