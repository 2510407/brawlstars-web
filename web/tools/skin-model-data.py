"""Compact GLB data whose rendered materials are entirely supplied separately."""
import copy
import hashlib
import json
import struct


def read_glb(raw):
    if len(raw) < 28 or raw[:4] != b"glTF" or struct.unpack_from("<II", raw, 4) != (2, len(raw)):
        raise ValueError("Expected a complete GLB 2 model")
    size, kind = struct.unpack_from("<I4s", raw, 12)
    if kind != b"JSON" or 20 + size + 8 > len(raw):
        raise ValueError("Invalid GLB JSON chunk")
    binary_size, kind = struct.unpack_from("<I4s", raw, 20 + size)
    if kind != b"BIN\0" or 28 + size + binary_size != len(raw):
        raise ValueError("Expected one embedded GLB binary chunk")
    return json.loads(raw[20:20 + size]), raw[28 + size:]


def payload_signature(graph, binary):
    """Describe exact numeric/structural data independently of storage offsets."""
    def normalize(value):
        if isinstance(value, list): return [normalize(child) for child in value]
        if not isinstance(value, dict): return value
        result = {}
        for key, child in value.items():
            if key != "bufferView": result[key] = normalize(child); continue
            view = graph["bufferViews"][child]
            start = view.get("byteOffset", 0)
            result[key] = {**{k: v for k, v in view.items() if k not in ("buffer", "byteOffset")},
                "dataSha256": hashlib.sha256(binary[start:start + view["byteLength"]]).hexdigest()}
        return result
    keys = ("accessors", "meshes", "nodes", "scenes", "skins", "animations", "scene", "cameras")
    value = {key: normalize(graph[key]) for key in keys if key in graph}
    value["materialBindings"] = [{"name": material.get("name", ""), "doubleSided": material.get("doubleSided", False)} for material in graph.get("materials", [])]
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def compact_model(raw, native_material_names):
    """Keep geometry, skins, animation values, material names and sidedness.

    ModelLibrary replaces every eligible triangle material with a native recipe.
    Its only inherited material property is sidedness. Preview PBR images are
    therefore redundant for these models. Other model kinds must not use this.
    """
    original, binary = read_glb(raw)
    if len(original.get("buffers", [])) != 1 or original["buffers"][0].get("uri"):
        raise ValueError("Expected one embedded buffer")
    if original.get("extensionsRequired") or original.get("extensions"):
        raise ValueError("Model extensions require a dedicated optimizer")
    if set(original.get("extensionsUsed", [])) - {"KHR_materials_unlit", "KHR_texture_transform"}:
        raise ValueError("Model extensions require a dedicated optimizer")
    materials = original.get("materials", [])
    for mesh in original.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            index = primitive.get("material")
            if primitive.get("mode", 4) != 4 or index is None or not 0 <= index < len(materials):
                raise ValueError("Only native-bound triangle materials are supported")
            if not {"NORMAL", "TEXCOORD_0"} <= set(primitive.get("attributes", {})):
                raise ValueError("Native replacement requires normals and UVs")
            if materials[index].get("name", "") not in native_material_names:
                raise ValueError("A rendered material has no native replacement")
    graph = copy.deepcopy(original)
    for name in ("images", "textures", "samplers"):
        graph.pop(name, None)
    graph["materials"] = [{key: value for key, value in material.items() if key in ("name", "doubleSided")} for material in materials]
    graph.pop("extensionsUsed", None)
    # Remove only image views without any remaining reference. All other views,
    # including currently unreferenced animation data, remain in the model.
    references = set()
    def collect(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == "bufferView": references.add(child)
                else: collect(child)
        elif isinstance(value, list):
            for child in value: collect(child)
    collect(graph)
    views = original.get("bufferViews", [])
    images = {image["bufferView"] for image in original.get("images", []) if "bufferView" in image}
    removed = images - references
    mapping, output, chunks, retained = {}, bytearray(), {}, []
    for index, view in enumerate(views):
        if index in removed: continue
        if view.get("buffer", 0) != 0 or view.get("extensions"):
            raise ValueError("Unsupported buffer view storage")
        start, size = view.get("byteOffset", 0), view["byteLength"]
        if start < 0 or size <= 0 or start + size > len(binary):
            raise ValueError("Buffer view exceeds its binary chunk")
        data = binary[start:start + size]
        digest = hashlib.sha256(data).digest()
        offset = chunks.get(digest)
        if offset is None:
            output.extend(b"\0" * (-len(output) % 4))
            offset = len(output); output.extend(data); chunks[digest] = offset
        elif output[offset:offset + size] != data:
            raise ValueError("Buffer hash collision")
        mapping[index] = len(retained)
        retained.append({**view, "byteOffset": offset})
    def remap(value):
        if isinstance(value, dict):
            return {key: mapping[child] if key == "bufferView" else remap(child) for key, child in value.items()}
        if isinstance(value, list): return [remap(child) for child in value]
        return value
    graph = remap(graph)
    graph["bufferViews"] = retained
    graph["buffers"][0]["byteLength"] = len(output)
    # Validate every retained view's exact bytes, including interleaved data and
    # animation timelines. No float conversion or quantization takes place.
    for old_index, new_index in mapping.items():
        before, after = views[old_index], retained[new_index]
        a, b, size = before.get("byteOffset", 0), after["byteOffset"], before["byteLength"]
        if binary[a:a + size] != output[b:b + size]:
            raise ValueError("Retained buffer view changed")
    if payload_signature(original, binary) != payload_signature(graph, output):
        raise ValueError("Geometry, skinning or animation data changed")
    text = json.dumps(graph, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    text += b" " * (-len(text) % 4); output.extend(b"\0" * (-len(output) % 4))
    result = struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(output)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(output), b"BIN\0") + output
    return result, {"sourceBytes": len(raw), "bytes": len(result), "removedImageBytes": sum(views[index]["byteLength"] for index in removed), "retainedViews": len(retained)}
