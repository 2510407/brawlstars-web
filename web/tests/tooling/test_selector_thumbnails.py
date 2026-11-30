import hashlib
import importlib.util
import io
from pathlib import Path
import struct
import unittest

from PIL import Image, PngImagePlugin

spec = importlib.util.spec_from_file_location("selector_thumbnails", Path(__file__).resolve().parents[2] / "tools/optimize-selector-thumbnails.py")
optimizer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(optimizer)


class SelectorThumbnailTests(unittest.TestCase):
    def test_retired_index_images_are_kept_when_another_consumer_still_uses_it(self):
        index = optimizer.PREFIX + "old/index.json"
        image = optimizer.PREFIX + "old/portrait.png"
        files = {"consumer.json": b'{"index":"/assets/' + index.encode() + b'"}',
                 index: b'{"image":"/assets/' + image.encode() + b'"}', image: b"image"}
        candidates = {index, image}
        self.assertEqual(optimizer.unused_paths(files, candidates, files.__getitem__), set())
        files["consumer.json"] = b"{}"
        self.assertEqual(optimizer.unused_paths(files, candidates, files.__getitem__), candidates)

    def test_lossless_conversion_preserves_transparent_rgb_and_partial_alpha(self):
        image = Image.new("RGBA", (4, 2))
        pixels = [(255, 20, 11, 0), (11, 252, 33, 1), (41, 99, 171, 127), (3, 199, 231, 255)] * 2
        image.putdata(pixels)
        source = io.BytesIO()
        image.save(source, format="PNG")
        encoded, identity = optimizer.lossless_png(source.getvalue())
        with Image.open(io.BytesIO(encoded)) as decoded:
            self.assertEqual(list(decoded.convert("RGBA").getdata()), pixels)
        self.assertEqual(identity, {"width": 4, "height": 2, "rgbaSha256": hashlib.sha256(image.tobytes()).hexdigest()})
        self.assertEqual(optimizer.lossless_png(source.getvalue())[0], encoded)
        self.assertEqual(optimizer.lossless_png(encoded)[0], encoded)

    def test_color_metadata_and_animated_images_require_explicit_handling(self):
        image = Image.new("RGBA", (2, 2), (200, 10, 30, 128))
        metadata = PngImagePlugin.PngInfo()
        metadata.add(b"gAMA", struct.pack(">I", 100000))
        source = io.BytesIO()
        image.save(source, format="PNG", pnginfo=metadata)
        with self.assertRaisesRegex(ValueError, "Color-managed"):
            optimizer.lossless_png(source.getvalue())
        source = io.BytesIO()
        image.save(source, format="PNG", save_all=True, append_images=[Image.new("RGBA", (2, 2), "blue")], duration=100)
        with self.assertRaisesRegex(ValueError, "single PNG"):
            optimizer.lossless_png(source.getvalue())

    def test_non_png_and_high_precision_input_are_rejected(self):
        source = io.BytesIO()
        Image.new("RGB", (2, 2), "red").save(source, format="JPEG")
        with self.assertRaisesRegex(ValueError, "single PNG"):
            optimizer.lossless_png(source.getvalue())
        source = io.BytesIO()
        Image.new("I;16", (2, 2), 1000).save(source, format="PNG")
        with self.assertRaisesRegex(ValueError, "8-bit PNG"):
            optimizer.lossless_png(source.getvalue())


if __name__ == "__main__":
    unittest.main()
