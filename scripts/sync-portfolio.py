"""
Copies the content of the portfolio site (https://isaddiq.github.io) into the
museum, so that a paper, tool, project, certificate or news item added there is
hung here without editing anything in this repository.

    python scripts/sync-portfolio.py                 clone the site and sync
    python scripts/sync-portfolio.py --source DIR    sync from a local checkout

The museum also reads the site's JSON live, each time it is opened, so new
items appear as soon as the site is published. This script keeps what a live
read cannot give: a snapshot to fall back on, wall-sized copies of the
pictures with their dimensions, and the texts that exist only in the site's
index.html (biography, research interests, education, reviewing, e-mail).

Writes  data/*.json                    the site's data files, as they are
        data/profile.json              the texts read from the site's index.html;
                                       fields only the museum has are kept
        assets/museum/<path>.webp      one copy of each picture (long edge <= MAX_EDGE)
        data/museum-textures.json      {site path: {src, w, h, sha}}

Pictures are rebuilt only when their source changed, and copies nothing uses
any more are deleted. The full-size originals stay on the site: the museum
links to them there. Run by .github/workflows/sync-portfolio.yml.
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None  # some certificate scans are 13100 x 7300

ROOT = Path(__file__).resolve().parent.parent
REPO = "https://github.com/isaddiq/isaddiq.github.io.git"
DATA = ROOT / "data"
MANIFEST = DATA / "museum-textures.json"
OUT_DIR = ROOT / "assets" / "museum"
MIRRORED = ["images", "icons", "logos"]  # the parts of assets/museum this script owns
MAX_EDGE = 2048
ICON_EDGE = 256
RASTER = {".jpg", ".jpeg", ".png", ".webp", ".gif"}

# Each data file with a test that it looks right: a half-written or renamed
# file on the site must never empty the museum.
DATA_FILES = {
    "publications.json": lambda d: isinstance(d.get("journals"), list) and d["journals"],
    "software.json": lambda d: isinstance(d.get("tools"), list) and d["tools"],
    "projects.json": lambda d: isinstance(d.get("research_projects"), list),
    "news.json": lambda d: isinstance(d, list) and d,
    "certificates.json": lambda d: isinstance(d.get("certifications"), list),
    "experience.json": lambda d: isinstance(d.get("academic_experience"), list),
    "skills.json": lambda d: isinstance(d, dict) and d,
    "seminars.json": lambda d: isinstance(d.get("seminars"), list),
    "collaborations.json": lambda d: isinstance(d.get("byAuthor"), list),
    "pages.json": lambda d: isinstance(d.get("papers"), dict),
}


def read_json(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, value, indent=2):
    text = json.dumps(value, ensure_ascii=False, indent=indent) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8", newline="\n")
    return True


# ---------------------------------------------------------------------------
# index.html
# ---------------------------------------------------------------------------

VOID = {"img", "br", "hr", "meta", "link", "input", "source", "wbr"}


class Node:
    def __init__(self, tag="", attrs=None, parent=None):
        self.tag, self.attrs, self.parent, self.children = tag, attrs or {}, parent, []

    def walk(self):
        for child in self.children:
            if isinstance(child, Node):
                yield child
                yield from child.walk()

    def all(self, tag=None, cls=None, id=None):
        return [n for n in self.walk()
                if (tag is None or n.tag == tag)
                and (cls is None or cls in (n.attrs.get("class") or "").split())
                and (id is None or n.attrs.get("id") == id)]

    def first(self, *args, **kw):
        found = self.all(*args, **kw)
        return found[0] if found else Node()

    @property
    def text(self):
        raw = "".join(c if isinstance(c, str) else c.text for c in self.children)
        return re.sub(r"\s+", " ", raw).strip() if self.tag else raw

    def lines(self):
        """Text split at <br>, without nested elements."""
        parts = [""]
        for c in self.children:
            if isinstance(c, str):
                parts[-1] += c
            elif c.tag == "br":
                parts.append("")
        return [t for t in (re.sub(r"\s+", " ", p).strip() for p in parts) if t]


class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = self.at = Node("root")

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.at)
        self.at.children.append(node)
        if tag not in VOID:
            self.at = node

    def handle_startendtag(self, tag, attrs):
        self.at.children.append(Node(tag, dict(attrs), self.at))

    def handle_endtag(self, tag):
        node = self.at
        while node and node.tag != tag:
            node = node.parent
        if node and node.parent:
            self.at = node.parent

    def handle_data(self, data):
        self.at.children.append(data)


def tidy(text):
    return re.sub(r"\s+([,.;:)])", r"\1", re.sub(r"\(\s+", "(", text))


def sync_profile(html, profile):
    """Update profile.json from the page. A part that is not found is left alone."""
    tree = Tree()
    tree.feed(html)
    page = tree.root
    missed = []

    def put(name, value, into=profile):
        if value:
            into[name] = value
        else:
            missed.append(name)

    home = page.first(id="home")
    put("name", home.first("h1").text)
    put("title", home.first("p", "title").text)
    put("about", [p.text for p in home.all("p", "bio-text")])
    portraits = [i.attrs["src"] for i in home.all("img", "profile-image") if i.attrs.get("src")]
    put("portraits", [{"src": src, "alt": profile.get("name", "")} for src in portraits])

    # Interests: the site's wording and pictures; the museum's icon and accent.
    known = {i["title"]: i for i in profile.get("researchInterests", [])}
    interests = []
    for card in home.all("button", "research-card"):
        title = card.first(cls="research-name").text
        entry = {"icon": "fas fa-compass", "accent": "#b08d57", **known.get(title, {}), "title": title,
                 "description": card.first(cls="research-desc").text, "image": card.attrs.get("data-image", "")}
        if title not in known:
            topics = card.attrs.get("data-topic", "")
            if card.attrs.get("data-count") == "projects":
                entry["room"] = "projects"
            else:
                entry["topic"] = topics if "|" not in topics else ""
        if title and entry["image"]:
            interests.append(entry)
    put("researchInterests", interests)

    known = {e.get("website"): e for e in profile.get("education", [])}
    education = []
    for item in page.first(id="education").all("article", "experience-item"):
        link = item.first("a", "company-name")
        facts = {f.first("dt").text.lower(): f.first("dd") for f in item.first("dl").all("div")}
        website = link.attrs.get("href", "")
        entry = {**known.get(website, {}), "id": known.get(website, {}).get("id") or f"edu_{len(education)}",
                 "degree": item.first(cls="role-title").text, "institution": link.text, "website": website,
                 "logo": item.first("img").attrs.get("src", ""), "duration": item.first(cls="exp-duration").text}
        for name in ("gpa", "advisor", "thesis", "award"):
            if name in facts:
                entry[name] = tidy(facts[name].text)
        if "advisor" in facts and facts["advisor"].first("a").attrs.get("href"):
            entry["advisorUrl"] = facts["advisor"].first("a").attrs["href"]
        if entry["degree"] and entry["institution"]:
            education.append(entry)
    put("education", education)

    reviewing = []
    for group in page.all(cls="review-group"):
        roles = [{"venue": li.first("strong").text, "role": li.first(cls="review-role").text or "Reviewer"}
                 for li in group.all("li")]
        if roles:
            reviewing.append({"publisher": group.first("dt").text, "roles": roles})
    put("reviewing", reviewing)

    section = page.first(id="contact")
    contact = profile.setdefault("contact", {})
    put("lead", section.first(cls="contact-lead").text, contact)
    emails = []
    for item in section.all(cls="contact-item"):
        link = item.first("a", "contact-value")
        if link.attrs.get("href", "").startswith("mailto:"):
            emails.append({"label": item.first("strong").text, "address": link.text, "note": item.first(cls="contact-note").text})
    put("emails", emails, contact)
    if emails:
        contact.update(email=emails[0]["address"], emailLabel=emails[0]["label"], emailNote=emails[0]["note"],
                       emailCompose=f"https://mail.google.com/mail/?view=cm&fs=1&to={emails[0]['address']}")
    lines = section.first(cls="location-address").lines()
    if lines:
        contact.setdefault("location", {})["lines"] = lines
    return missed


# ---------------------------------------------------------------------------
# Pictures
# ---------------------------------------------------------------------------

def wanted_pictures(site, profile):
    """Every picture the museum hangs, as the site's path to it."""
    load = lambda name: read_json(DATA / name, {})
    out = set()
    add = lambda path: path and not re.match(r"https?:", path) and "/" in path and out.add(path)
    for tool in load("software.json").get("tools", []):
        add(tool.get("previewImage"))
    for group in load("projects.json").values():
        for project in group if isinstance(group, list) else []:
            add(project.get("image"))
    for cert in load("certificates.json").get("certifications", []):
        add(cert.get("image"))
    for sem in load("seminars.json").get("seminars", []):
        add(sem.get("image"))
    for item in load("news.json"):
        add(item.get("thumbnail"))
        for img in item.get("images") or []:
            add(img.get("src"))
            add(img.get("fallback"))
    experience = load("experience.json")
    for role in experience.get("academic_experience", []) + experience.get("industry_experience", []):
        add(role.get("logo"))
    for cat in load("skills.json").values():
        for skill in cat.get("skills", []):
            add(skill.get("icon"))
    for key in ("portraits", "researchInterests", "education"):
        for item in profile.get(key, []):
            add(item.get("src") or item.get("image") or item.get("logo"))
    for gallery in (read_json(DATA / "galleries.json", {}) or {}).get("galleries", []):
        for item in gallery.get("items", []):
            add(item.get("image"))
    for cover in sorted((site / "assets/images/covers").glob("*")):
        add(cover.relative_to(site).as_posix())
    # The museum's own pictures, which the site does not have.
    for path in (ROOT / "assets/images/venues").glob("*"):
        add(path.relative_to(ROOT).as_posix())
    return sorted(out)


def build_picture(source, rel, out):
    with Image.open(source) as raw:
        # Animated pictures: a frame from the middle, where there is something to see.
        if getattr(raw, "n_frames", 1) > 1:
            raw.seek(raw.n_frames // 2)
        # Phone photos store their rotation as an EXIF tag; bake it in.
        im = ImageOps.exif_transpose(raw)
        size = im.size
        edge = ICON_EDGE if rel.startswith("assets/icons") else MAX_EDGE
        alpha = im.mode in ("RGBA", "LA") or "transparency" in im.info
        frame = im.convert("RGBA" if alpha else "RGB")
        if max(size) > edge:
            frame.thumbnail((edge, edge), Image.LANCZOS)
        out.parent.mkdir(parents=True, exist_ok=True)
        frame.save(out, "WEBP", quality=85, method=6)
    return size


def sync_pictures(site, profile):
    before = read_json(MANIFEST, {})
    manifest = {}
    built = 0
    used = set()
    for rel in wanted_pictures(site, profile):
        source = site / rel
        own = not source.exists() and (ROOT / rel).exists()
        if own:
            source = ROOT / rel
        if source.suffix.lower() not in RASTER:
            continue    # vector logos are shown straight from the site
        if not source.exists():
            print(f"  missing on the site: {rel}")
            if rel in before:
                manifest[rel] = before[rel]
                used.add(ROOT / before[rel]["src"])
            continue
        sha = hashlib.sha1(source.read_bytes()).hexdigest()[:12]
        # The museum's own webp pictures are used as they are; no second copy.
        out = source if own and source.suffix == ".webp" else (OUT_DIR / Path(rel).relative_to("assets")).with_suffix(".webp")
        if out in used and out != source:   # a.png and a.webp side by side
            out = out.with_name(f"{out.stem}-{source.suffix[1:]}.webp")
        used.add(out)
        old = before.get(rel)
        src = out.relative_to(ROOT).as_posix()
        if old and old.get("sha") == sha and old["src"] == src and out.exists():
            manifest[rel] = old
            continue
        if out == source:
            with Image.open(source) as im:
                w, h = im.size
        else:
            w, h = build_picture(source, rel, out)
            built += 1
        manifest[rel] = {"src": src, "w": w, "h": h, "sha": sha}
    removed = 0
    for part in MIRRORED:
        for path in (OUT_DIR / part).rglob("*"):
            if path.is_file() and path not in used:
                path.unlink()
                removed += 1
    write_json(MANIFEST, manifest, indent=1)
    print(f"pictures: {len(manifest)} in use, {built} built, {removed} unused copies deleted")


def sync(site):
    for name, valid in DATA_FILES.items():
        value = read_json(site / "data" / name)
        if value is None or not valid(value):
            print(f"  skipped {name}: missing or not in the expected shape")
        elif write_json(DATA / name, value):
            print(f"  updated {name}")
    # Both repositories refresh the Scholar numbers; keep whichever is newer.
    theirs, ours = read_json(site / "data/scholar.json", {}), read_json(DATA / "scholar.json", {})
    if theirs.get("citations") and str(theirs.get("updated", "")) > str(ours.get("updated", "")):
        write_json(DATA / "scholar.json", theirs)
        print("  updated scholar.json")
    profile = read_json(DATA / "profile.json", {})
    missed = sync_profile((site / "index.html").read_text(encoding="utf-8"), profile)
    if missed:
        print(f"::warning::Not found in the site's index.html, kept as they were: {', '.join(missed)}")
    if write_json(DATA / "profile.json", profile):
        print("  updated profile.json")
    sync_pictures(site, profile)


def main():
    parser = argparse.ArgumentParser(description="Sync the museum with the portfolio site.")
    parser.add_argument("--source", type=Path, help="a local checkout of the site (default: clone it)")
    args = parser.parse_args()
    if args.source:
        return sync(args.source.resolve())
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        subprocess.run(["git", "clone", "--quiet", "--depth", "1", REPO, tmp], check=True)
        sync(Path(tmp))


if __name__ == "__main__":
    sys.exit(main())
