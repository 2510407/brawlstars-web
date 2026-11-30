"""Deterministic content-addressed packages shared by runtime and native inputs."""
import gzip
import hashlib
import json
import os
import struct
from pathlib import Path

MAX_OBJECT_BYTES = 256 * 1024 * 1024
PART_TARGET_BYTES = 1_750_000_000
MAX_PART_BYTES = 2_147_483_648
ZSTD_LEVEL = 18


def is_within(path, directory):
    def normalized(value):
        resolved = Path(value).resolve()
        if os.name == "nt":
            text = str(resolved)
            if text.startswith("\\\\?\\UNC\\"):
                resolved = Path("\\\\" + text[8:])
            elif text.startswith("\\\\?\\") and len(text) > 6 and text[5:7] == ":\\":
                resolved = Path(text[4:])
        return resolved
    return normalized(path).is_relative_to(normalized(directory))


def inspect(path):
    with Path(path).open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {"sha256": digest, "bytes": Path(path).stat().st_size}


def write_packages(group, files, sources, output, target=PART_TARGET_BYTES, codec="gzip", order=None):
    """Store each SHA once; bound compressed parts below GitHub's 2 GiB limit."""
    sizes = {}
    for entry in files.values():
        if not 0 <= entry["bytes"] <= MAX_OBJECT_BYTES:
            raise ValueError("Asset exceeds the supported object size")
        if entry["sha256"] in sizes and sizes[entry["sha256"]] != entry["bytes"]:
            raise ValueError("Asset hash has conflicting sizes")
        sizes[entry["sha256"]] = entry["bytes"]
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    parts = []
    if codec not in ("gzip", "zstd"):
        raise ValueError("Unsupported package compression")
    ordered = sorted(sizes) if order is None else order
    if len(ordered) != len(sizes) or set(ordered) != set(sizes):
        raise ValueError("Package order must include every object exactly once")
    if codec == "zstd":
        try:
            import zstandard
        except ImportError as error:
            raise RuntimeError("Install publication dependencies: pip install -r web/tools/requirements.txt") from error
        parameters = zstandard.ZstdCompressionParameters.from_level(ZSTD_LEVEL, window_log=27, enable_ldm=True)
    pending = iter(ordered)
    digest = next(pending, None)
    while digest is not None:
        name = f"{group}-{len(parts) + 1:02d}.bin.{'zst' if codec == 'zstd' else 'gz'}"
        path = output / name
        temporary = path.with_suffix(".partial")
        try:
            with temporary.open("wb") as raw:
                if codec == "zstd":
                    compressor = zstandard.ZstdCompressor(compression_params=parameters).stream_writer(raw, closefd=False)
                else:
                    compressor = gzip.GzipFile(filename="", fileobj=raw, mode="wb", compresslevel=6, mtime=0)
                with compressor as stream:
                    while digest is not None:
                        stream.write(bytes.fromhex(digest) + struct.pack(">Q", sizes[digest]))
                        checksum, written = hashlib.sha256(), 0
                        with sources[digest].open("rb") as source:
                            while block := source.read(1024 * 1024):
                                stream.write(block)
                                checksum.update(block)
                                written += len(block)
                        if checksum.hexdigest() != digest or written != sizes[digest]:
                            raise ValueError(f"Asset changed while packaging: {sources[digest]}")
                        digest = next(pending, None)
                        if raw.tell() >= target:
                            break
            if temporary.stat().st_size >= MAX_PART_BYTES:
                raise ValueError("Compressed package exceeds the release asset limit")
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
        parts.append({"name": name, **inspect(path), **({"compression": "zstd"} if codec == "zstd" else {})})
        print(f"{name}: {parts[-1]['bytes']:,} bytes", flush=True)
    return parts


def write_manifest(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".partial")
    try:
        temporary.write_text(json.dumps(value, separators=(",", ":")) + "\n", encoding="utf-8")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
