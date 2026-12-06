"""Read Nuxt's serialized public state as data, never execute JavaScript."""
import esprima

class StateError(ValueError):
    pass

UNSAFE_KEYS = ("__proto__", "constructor", "prototype")
MAX_SOURCE = 2_000_000

def read_state(source):
    if len(source) > MAX_SOURCE:
        raise StateError("Serialized state too large")
    try:
        tree = esprima.parseScript(source).toDict()
    except Exception as exc:
        raise StateError("Unsupported serialized state") from exc
    body = tree.get("body", [])
    if len(body) != 1 or body[0].get("type") != "ExpressionStatement":
        raise StateError("Expected one state assignment")
    assignment = body[0]["expression"]
    left = assignment.get("left", {})
    if (assignment.get("type") != "AssignmentExpression" or assignment.get("operator") != "="
        or left.get("type") != "MemberExpression" or left.get("computed")
        or left.get("object", {}).get("name") != "window"
        or left.get("property", {}).get("name") != "__NUXT__"):
        raise StateError("Not a Nuxt state assignment")
    env = {"undefined": None, "NaN": None, "Infinity": None}
    budget = [150000]

    def value(node, depth=0):
        budget[0] -= 1
        if budget[0] < 0 or depth > 100:
            raise StateError("State complexity limit")
        kind = node.get("type")
        if kind == "Literal":
            if "regex" in node:
                raise StateError("Regex is not data")
            return node.get("value")
        if kind == "NewExpression" and node.get("callee",{}).get("name") == "Set" and len(node.get("arguments",[])) == 1:
            return value(node["arguments"][0], depth+1)
        if kind == "CallExpression" and node.get("callee",{}).get("name") == "Array" and len(node.get("arguments",[])) == 1:
            length=value(node["arguments"][0],depth+1)
            if type(length) != int or not 0 <= length <= 10000: raise StateError("Invalid array size")
            return [None]*length
        if kind == "Identifier":
            if node["name"] not in env:
                raise StateError("Unknown state reference: " + node["name"])
            return env[node["name"]]
        if kind == "ArrayExpression":
            return [value(x, depth+1) if x else None for x in node["elements"]]
        if kind == "ObjectExpression":
            out = {}
            for p in node["properties"]:
                if p.get("kind") != "init" or p.get("method") or p.get("computed"):
                    raise StateError("Executable property rejected")
                key = p["key"].get("name", p["key"].get("value"))
                if key in UNSAFE_KEYS:
                    raise StateError("Unsafe state key")
                out[str(key)] = value(p["value"], depth+1)
            return out
        if kind == "UnaryExpression" and node["operator"] in ("-", "+", "!", "void"):
            v = value(node["argument"], depth+1)
            if node["operator"] == "void": return None
            if node["operator"] == "!": return not v
            if type(v) not in (int, float): raise StateError("Numeric literal expected")
            return -v if node["operator"] == "-" else v
        raise StateError("Executable syntax rejected: " + str(kind))

    right = assignment["right"]
    if right["type"] != "CallExpression":
        return value(right)
    fn = right["callee"]
    if fn["type"] != "FunctionExpression" or fn.get("async") or fn.get("generator"):
        raise StateError("Only a data serialization function is accepted")
    args = [value(x) for x in right["arguments"]]
    if len(args) != len(fn["params"]): raise StateError("State arity mismatch")
    for p, v in zip(fn["params"], args):
        if p["type"] != "Identifier": raise StateError("Unsupported parameter")
        env[p["name"]] = v
    statements = fn["body"]["body"]
    for i, statement in enumerate(statements):
        if statement["type"] == "ReturnStatement":
            if i != len(statements)-1: raise StateError("Unexpected trailing code")
            return value(statement["argument"])
        if statement["type"] != "ExpressionStatement":
            raise StateError("Unexpected state statement")
        expr = statement["expression"]
        target = expr.get("left", {})
        if (expr["type"] != "AssignmentExpression" or expr.get("operator") != "="
            or target.get("type") != "MemberExpression"
            or target.get("object", {}).get("type") != "Identifier"
            or target["object"]["name"] not in env):
            raise StateError("Unexpected state mutation")
        obj = env[target["object"]["name"]]
        prop = target["property"]
        if target.get("computed"):
            # Only literal keys: arr[3]=... or obj["key"]=...; never a computed expression.
            if prop.get("type") != "Literal" or "regex" in prop:
                raise StateError("Unexpected state mutation")
            key = prop.get("value")
        else:
            key = prop.get("name")
        if isinstance(obj, list) and type(key) is int:
            if not 0 <= key < len(obj):
                raise StateError("Array index outside serialized length")
            obj[key] = value(expr["right"])
            continue
        if not isinstance(obj, dict) or not isinstance(key, str) or key in UNSAFE_KEYS:
            raise StateError("Only local plain object properties are accepted")
        obj[key] = value(expr["right"])
    raise StateError("Missing serialized return")
