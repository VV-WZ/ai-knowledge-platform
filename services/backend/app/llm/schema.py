"""Tiny JSON Schema validator used for structured model output.

Only the subset that the adapter relies on is implemented so the backend does
not need an extra dependency. It is strict enough to reject missing fields,
wrong types and unexpected properties.
"""

from __future__ import annotations

from typing import Any

_TYPE_MAP: dict[str, Any] = {
    "object": dict,
    "array": list,
    "string": str,
    "integer": int,
    "number": (int, float),
    "boolean": bool,
    "null": type(None),
}


def validate_json_schema(
    instance: Any, schema: dict[str, Any], *, path: str = "$"
) -> list[str]:
    """Return a list of human-readable violations (empty means valid)."""

    if not isinstance(schema, dict):
        return [f"{path}: schema 必须是对象"]
    return _validate(instance, schema, path, schema, depth=0)


def _resolve_ref(ref: str, root: dict[str, Any]) -> dict[str, Any] | None:
    if not ref.startswith("#/"):
        return None
    target: Any = root
    for part in ref[2:].split("/"):
        if not isinstance(target, dict):
            return None
        target = target.get(part)
    return target if isinstance(target, dict) else None


def _validate(
    instance: Any,
    schema: dict[str, Any],
    path: str,
    root: dict[str, Any],
    *,
    depth: int,
) -> list[str]:
    if depth > 40:
        return [f"{path}: schema 嵌套过深"]
    if "$ref" in schema:
        resolved = _resolve_ref(str(schema["$ref"]), root)
        if resolved is None:
            return [f"{path}: 无法解析 $ref {schema['$ref']}"]
        return _validate(instance, resolved, path, root, depth=depth + 1)

    errors: list[str] = []

    for combinator in ("allOf", "anyOf", "oneOf"):
        options = schema.get(combinator)
        if not isinstance(options, list) or not options:
            continue
        results = [_validate(instance, option, path, root, depth=depth + 1) for option in options]
        if combinator == "allOf":
            for result in results:
                errors.extend(result)
        elif combinator == "anyOf" and all(results):
            errors.append(f"{path}: 不满足 anyOf 中的任何一项")
        elif combinator == "oneOf" and sum(1 for result in results if not result) != 1:
            errors.append(f"{path}: 必须恰好满足 oneOf 中的一项")

    expected = schema.get("type")
    if expected is not None:
        types = expected if isinstance(expected, list) else [expected]
        if not any(_matches_type(instance, str(item)) for item in types):
            errors.append(f"{path}: 期望类型 {expected}，实际为 {type(instance).__name__}")
            return errors

    if "const" in schema and instance != schema["const"]:
        errors.append(f"{path}: 值必须为 {schema['const']!r}")
    enum = schema.get("enum")
    if isinstance(enum, list) and instance not in enum:
        errors.append(f"{path}: 值必须是 {enum!r} 之一")

    if isinstance(instance, dict):
        required = schema.get("required")
        if isinstance(required, list):
            for key in required:
                if key not in instance:
                    errors.append(f"{path}: 缺少必填字段 {key}")
        properties = schema.get("properties")
        if isinstance(properties, dict):
            for key, sub_schema in properties.items():
                if key in instance and isinstance(sub_schema, dict):
                    errors.extend(
                        _validate(
                            instance[key],
                            sub_schema,
                            f"{path}.{key}",
                            root,
                            depth=depth + 1,
                        )
                    )
            additional = schema.get("additionalProperties")
            if additional is False:
                for key in instance:
                    if key not in properties:
                        errors.append(f"{path}: 不允许的字段 {key}")

    if isinstance(instance, list):
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for index, item in enumerate(instance):
                errors.extend(
                    _validate(item, item_schema, f"{path}[{index}]", root, depth=depth + 1)
                )
        min_items = schema.get("minItems")
        if isinstance(min_items, int) and len(instance) < min_items:
            errors.append(f"{path}: 数组长度不能小于 {min_items}")
        max_items = schema.get("maxItems")
        if isinstance(max_items, int) and len(instance) > max_items:
            errors.append(f"{path}: 数组长度不能大于 {max_items}")

    if isinstance(instance, str):
        min_length = schema.get("minLength")
        if isinstance(min_length, int) and len(instance) < min_length:
            errors.append(f"{path}: 字符串长度不能小于 {min_length}")
        max_length = schema.get("maxLength")
        if isinstance(max_length, int) and len(instance) > max_length:
            errors.append(f"{path}: 字符串长度不能大于 {max_length}")

    if isinstance(instance, (int, float)) and not isinstance(instance, bool):
        minimum = schema.get("minimum")
        if isinstance(minimum, (int, float)) and instance < minimum:
            errors.append(f"{path}: 不能小于 {minimum}")
        maximum = schema.get("maximum")
        if isinstance(maximum, (int, float)) and instance > maximum:
            errors.append(f"{path}: 不能大于 {maximum}")

    return errors


def _matches_type(value: Any, expected: str) -> bool:
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    target = _TYPE_MAP.get(expected)
    if target is None:
        return True
    return isinstance(value, target)
