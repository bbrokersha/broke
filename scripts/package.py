"""Package local source and the existing production build using Python's stdlib."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "outputs"
SOURCE_DIRS = ("src", "public", "scripts", "tests", "docs", "fixtures", ".github")
SOURCE_FILES = (
    "AGENTS.md", "README.md", "CONTRIBUTING.md", "LICENSE", "THIRD_PARTY_NOTICES.md",
    "package.json", "package-lock.json", "components.json", "index.html",
    "tsconfig.json", "vite.config.ts", "playwright.config.ts",
    "playwright.production.config.ts", ".editorconfig", ".gitignore", ".prettierignore",
)
EXCLUDED = {".DS_Store", "__pycache__", ".git", "node_modules", ".env"}


def collect(directory):
    return [path for path in directory.rglob("*")
            if path.is_file() and not path.is_symlink()
            and not any(part in EXCLUDED or part.startswith(".env.")
                        for part in path.relative_to(directory).parts)
            and path.resolve().is_relative_to(ROOT)]


def package():
    if not (ROOT / "dist/index.html").is_file():
        raise SystemExit("Production build missing. Run npm run build first.")
    source = [ROOT / name for name in SOURCE_FILES if (ROOT / name).is_file()]
    for folder in SOURCE_DIRS:
        source.extend(collect(ROOT / folder))
    OUT.mkdir(exist_ok=True)
    report = {}
    # Build and validate both archives before replacing existing deliverables.
    with TemporaryDirectory(dir=OUT) as staging:
        for name, files, base in (
            ("broke-source.zip", source, ROOT),
            ("broke-dist.zip", collect(ROOT / "dist"), ROOT / "dist"),
        ):
            target = Path(staging) / name
            with ZipFile(target, "w", ZIP_DEFLATED) as archive:
                for path in sorted(set(files)):
                    if path.is_symlink():
                        raise SystemExit(f"Refusing a symlink: {path.name}")
                    archive.write(path, path.relative_to(base))
            with ZipFile(target) as archive:
                if archive.testzip() is not None or "index.html" not in archive.namelist():
                    raise SystemExit(f"Archive verification failed: {name}")
                count = len(archive.namelist())
            report[name] = {"files": count, "bytes": target.stat().st_size,
                            "sha256": hashlib.sha256(target.read_bytes()).hexdigest()}
        for name in report:
            (Path(staging) / name).replace(OUT / name)
    (OUT / "broke-archives.json").write_text(json.dumps(report, indent=2) + "\n")
    for name, info in report.items():
        print(f"{name}: {info['files']} files, {info['bytes']} bytes, integrity PASS")


if __name__ == "__main__":
    package()
