"""Publishes the app: copies app/ (with its data) to the gh-pages branch, which GitHub Pages serves.

Run:  python pipeline/publish.py            publish the data already built
      python pipeline/publish.py --build    build the data first (python pipeline/build_data.py)
      python pipeline/publish.py --dry-run  do everything except the push

The data never enters the main branch: it changes every session and would add megabytes of history a day.
gh-pages holds a single commit, replaced on each publish. Nothing is pushed unless the data check passes,
and the check compares the build with what is online, so a bad day at a source leaves the site as it was.

Credentials are whatever git already uses for the remote; this script holds none. Standard library only.
"""
import json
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

sys.path.insert(0, str(ROOT / "pipeline"))
import check_data  # noqa: E402


def git(*args, cwd=ROOT, check=True):
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode:
        sys.exit(f"git {' '.join(args[:2])} failed:\n{(r.stdout + r.stderr).strip()}")
    return r.stdout.strip()


def pages_url(remote):
    """https://github.com/owner/repo(.git) or git@github.com:owner/repo(.git) -> https://owner.github.io/repo/"""
    m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?/?$", remote)
    return f"https://{m.group(1).lower()}.github.io/{m.group(2)}/" if m else None


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    if "--build" in sys.argv:
        r = subprocess.run([sys.executable, str(ROOT / "pipeline" / "build_data.py")])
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
        git("push", "--force", remote, f"HEAD:refs/heads/{BRANCH}", cwd=out)
    print(f"Published {files} files to {BRANCH}: {site or remote}")


if __name__ == "__main__":
    main()
