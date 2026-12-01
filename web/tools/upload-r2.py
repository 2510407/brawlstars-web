"""Upload verified runtime assets to Cloudflare R2 (requires: pip install boto3).

Environment: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
Run from any directory: python web/tools/upload-r2.py
"""
import concurrent.futures
import hashlib
import json
import mimetypes
import os
from pathlib import Path

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "web/public/assets"
MANIFEST = ROOT / "web/assets/runtime.json"
MAX_WORKERS = 8


def required(name):
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Set {name} before uploading")
    return value


def main():
    account = required("R2_ACCOUNT_ID")
    bucket = required("R2_BUCKET")
    client = boto3.client(
        "s3",
        region_name="auto",
        endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
        aws_access_key_id=required("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=required("R2_SECRET_ACCESS_KEY"),
        config=Config(retries={"max_attempts": 8, "mode": "standard"}),
    )
    entries = json.loads(MANIFEST.read_text())["files"]
    if not BASE.is_dir():
        raise SystemExit("Assets missing. Run npm start once and stop the dev server after setup.")
    print(f"Checking {len(entries)} assets; expected total {sum(x['bytes'] for x in entries.values()) / 1e9:.2f} GB.")

    def upload(item):
        key, expected = item
        path = BASE / key
        if not path.is_file() or path.stat().st_size != expected["bytes"]:
            raise ValueError(f"Missing or incorrect local asset: {key}")
        try:
            remote = client.head_object(Bucket=bucket, Key=key)
            if (remote["ContentLength"] == expected["bytes"]
                    and remote.get("Metadata", {}).get("sha256") == expected["sha256"]):
                return "skipped"
        except ClientError as error:
            if error.response["Error"]["Code"] not in ("404", "NoSuchKey", "NotFound"):
                raise
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected["sha256"]:
            raise ValueError(f"SHA256 mismatch: {key}")
        kind = mimetypes.guess_type(key)[0] or "application/octet-stream"
        with path.open("rb") as stream:
            client.put_object(
                Bucket=bucket, Key=key, Body=stream, ContentLength=expected["bytes"],
                ContentType=kind, Metadata={"sha256": expected["sha256"]},
            )
        return "uploaded"

    counts = {"skipped": 0, "uploaded": 0}
    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(upload, item): item[0] for item in entries.items()}
        try:
            for future in concurrent.futures.as_completed(futures):
                counts[future.result()] += 1
                done = sum(counts.values())
                if done % 500 == 0 or done == len(entries):
                    print(f"{done}/{len(entries)}: {counts['uploaded']} uploaded, {counts['skipped']} already present")
        except BaseException:
            for future in futures:
                future.cancel()
            raise
    print("R2 upload complete.")


if __name__ == "__main__":
    main()
