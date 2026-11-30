"""Select browser skin dependencies, excluding retained analysis provenance."""
import json
import re
from pathlib import Path

SKINS = "native/skin_actor_batches/"


def browser_files(files, base, source=None):
    """Keep every actor and follow its manifests, faces, models and textures.

    sourceResources is a publication-time evidence inventory, never consumed by
    SkinActorLibrary. Original game inputs belong to the separate native group.
    No character, skin, animation or browser-facing manifest is removed.
    """
    resources = {name for name in files if name.startswith(SKINS) and "/resources/" in name}
    pending = {name for name in files if name.endswith(".json") and not name.startswith(SKINS)}
    if source is None:
        pending.update(name for name in files if name.endswith(".json") and name.startswith(SKINS) and name not in resources)
    if source is not None:
        for path in Path(source).rglob("*.ts"):
            for name in re.findall(r"/assets/([^\s\"'`<>]+)", path.read_text(encoding="utf-8")):
                if not name.startswith(SKINS): continue
                if name.endswith("/package.json") and name not in files:
                    raise ValueError(f"Browser skin package is missing: {name}")
                if name in files: pending.add(name)
    visited, referenced, actors = set(), set(), {}

    def walk(value, provenance=False):
        if isinstance(value, dict):
            for key, child in value.items():
                if not (provenance and key == "sourceResources"):
                    walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)
        elif isinstance(value, str) and value.startswith("/assets/" + SKINS):
            name = value[len("/assets/"):]
            if name in files:
                referenced.add(name)
            elif re.search(r"/resources/[a-f0-9]{64}$", name):
                raise ValueError(f"Browser skin dependency is missing: {name}")

    while pending:
        batch = pending - visited
        pending = set()
        for name in sorted(batch):
            visited.add(name)
            with (Path(base) / name).open("rb") as stream:
                if stream.read(64).lstrip()[:1] not in (b"{", b"["):
                    continue
                stream.seek(0)
                raw = stream.read()
                if ("/assets/" + SKINS).encode() not in raw:
                    continue
                value = json.loads(raw)
            provenance = name.startswith(SKINS) and "/actors/" in name and name.endswith("/package.json")
            if provenance:
                actors[value["id"]] = value
            walk(value, provenance)
        pending = referenced - visited
    for name, actor in actors.items():
        character = actor["sourceRows"]["character"]
        pet = actor["sourceRows"].get("skin", {}).get("PetSkin")
        if pet and (character.get("AlwaysShowWithPet") == "true" or character.get("ShowPetInHeroScreen") == "true") and pet not in actors:
            raise ValueError(f"Browser skin companion is missing: {name} -> {pet}")
    return {name: entry for name, entry in files.items() if not name.startswith(SKINS) or name in visited}


def package_order(files, base):
    """Place related models together so the compressor can share their bytes."""
    model_owners = {}

    def read(name):
        return json.loads((Path(base) / name).read_bytes()) if name in files else {}

    def register(path, owner, actor_id):
        name = path.removeprefix("/assets/")
        if name not in files:
            raise ValueError(f"Browser model is missing: {name}")
        digest = files[name]["sha256"]
        family = (owner, actor_id)
        model_owners[digest] = min(model_owners.get(digest, family), family)

    game = read("game-data.json")
    owner_by_character = {}
    owner_by_id = {}
    for actor in game.get("roster", []):
        character = actor["character"]
        owner = character["Name"]
        owner_by_character[owner] = owner
        owner_by_id[actor["id"]] = owner
        for field in ("BuddyCharacter", "Pet", "AltPet"):
            for dependent in character.get(field, "").split(";"):
                if dependent.strip():
                    owner_by_character.setdefault(dependent.strip(), owner)
    for actor in [*game.get("roster", []), *game.get("pets", [])]:
        character = actor["character"]["Name"]
        register(actor["model"], owner_by_character.get(character, character), "0:" + actor["id"])

    presentation = read("presentation-actors.json")
    for owner_id, actor_id in presentation.get("owners", {}).items():
        actor = presentation["actors"][actor_id]
        owner = owner_by_id.get(owner_id, actor["character"]["Name"])
        register(actor["model"], owner, "1:" + actor_id)

    for actor_id, actor in read("buffies/actors.json").get("actors", {}).items():
        character = actor["skinConf"]["Character"].split(";")[0]
        register(actor["model"], owner_by_character.get(character, character), "2:" + actor_id)

    for name in sorted(files):
        if "/actors/" not in name or not name.endswith("/package.json"):
            continue
        descriptor = json.loads((Path(base) / name).read_bytes())
        manifest = descriptor["manifests"]["standalone-manifest.json"]["path"].removeprefix("/assets/")
        standalone = json.loads((Path(base) / manifest).read_bytes())
        character = descriptor["sourceRows"]["character"]["Name"]
        owner = owner_by_character.get(character, character)
        for actor in standalone["actors"].values():
            register(actor["model"], owner, "3:" + descriptor["id"])
    objects = {}
    for name, entry in sorted(files.items()):
        objects.setdefault(entry["sha256"], name)
    def key(digest):
        if digest in model_owners:
            return (0, *model_owners[digest], digest)
        name = objects[digest]
        return (1, name.rsplit("/", 1)[0], name.rsplit("/", 1)[-1], digest)
    return sorted(objects, key=key)
