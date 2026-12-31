"""A small template language. It is the part of Jinja that this site needs, so Flask users will know it.

    {{ skill.name }}                         prints a value and makes < > & " safe
    {{ project.lead | prose }}               runs the value through a function first
    {% if project.link %} {% elif x %} {% else %} {% endif %}
    {% for skill in skills %} {% endfor %}   loop.index, loop.first and loop.last work inside
    {% set wide = true %}
    {% include "card.html" %}                the included file sees the same names
    {# a note that is not printed #}
"""
import ast
import html
import operator
import re

TOKEN = re.compile(r"(\{\{.*?\}\}|\{%.*?%\}|\{#.*?#\})", re.S)
ALONE = re.compile(r"^[ \t]*(\{%[^\n]*?%\}|\{#.*?#\})[ \t]*\n", re.M | re.S)  # a tag alone on its line leaves no empty line
COMPARE = {ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt, ast.GtE: operator.ge,
           ast.In: lambda a, b: a in b, ast.NotIn: lambda a, b: a not in b}


class Safe(str):
    """Text that is HTML already, so it is printed as it is."""


class TemplateError(Exception):
    pass


def value_of(node, scope):
    """Works out one expression. Only the kinds listed here are allowed."""
    match node:
        case ast.Constant():
            return node.value
        case ast.Name(id=name):
            if name in ("true", "false", "none"):
                return {"true": True, "false": False, "none": None}[name]
            if name not in scope:
                raise TemplateError(f'"{name}" is not known here')
            return scope[name]
        case ast.Attribute(value=base, attr=name):
            owner = value_of(base, scope)
            return owner.get(name) if isinstance(owner, dict) else getattr(owner, name)
        case ast.Subscript(value=base, slice=key):
            return value_of(base, scope)[value_of(key, scope)]
        case ast.BoolOp(op=op, values=parts):
            result = None
            for part in parts:
                result = value_of(part, scope)
                if bool(result) == isinstance(op, ast.Or):
                    break
            return result
        case ast.UnaryOp(op=ast.Not(), operand=part):
            return not value_of(part, scope)
        case ast.IfExp(test=test, body=yes, orelse=no):
            return value_of(yes if value_of(test, scope) else no, scope)
        case ast.Compare(left=left, ops=ops, comparators=others):
            left = value_of(left, scope)
            for op, other in zip(ops, others):
                right = value_of(other, scope)
                if not COMPARE[type(op)](left, right):
                    return False
                left = right
            return True
        case ast.BinOp(left=left, op=ast.Add(), right=right):
            return value_of(left, scope) + value_of(right, scope)
        case ast.BinOp(left=left, op=ast.BitOr(), right=ast.Call(func=func, args=args)):
            return value_of(func, scope)(value_of(left, scope), *(value_of(a, scope) for a in args))
        case ast.BinOp(left=left, op=ast.BitOr(), right=func):
            return value_of(func, scope)(value_of(left, scope))
        case ast.Call(func=func, args=args, keywords=named):
            return value_of(func, scope)(*(value_of(a, scope) for a in args), **{k.arg: value_of(k.value, scope) for k in named})
    raise TemplateError(f"{ast.unparse(node)} is not allowed in a template")


def printed(value, text):
    if value is None:
        raise TemplateError(f"{text} is empty")
    return value if isinstance(value, Safe) else html.escape(str(value), quote=True)


class Templates:
    """Loads templates from the given folders and fills them in."""

    def __init__(self, *folders, **shared):
        self.folders, self.shared, self.ready = folders, shared, {}

    def render(self, name, **values):
        out = []
        self._run(self._load(name), {**self.shared, **values}, out)
        return Safe("".join(out))

    def _load(self, name):
        if name not in self.ready:
            path = next((f / name for f in self.folders if (f / name).exists()), None)
            if path is None:
                raise TemplateError(f"There is no template called {name}")
            tokens = TOKEN.split(ALONE.sub(r"\1", path.read_text(encoding="utf-8")))
            self.ready[name] = self._parse(tokens, name)
        return self.ready[name]

    def _parse(self, tokens, name):
        """Turns the text into a tree of steps: ("text", …), ("print", …), ("if", …), ("for", …), ("set", …), ("include", …)."""
        line, stack = 1, [("file", [], None)]

        def expression(text):
            try:
                return ast.parse(text.strip(), mode="eval").body
            except SyntaxError:
                raise TemplateError(f"{name}, line {line}: can't read {text.strip()!r}") from None

        for token in tokens:
            here = stack[-1][1]
            if token.startswith("{{"):
                here.append(("print", expression(token[2:-2]), token, f"{name}, line {line}"))
            elif token.startswith("{%"):
                word, _, rest = token[2:-2].strip().partition(" ")
                where = f"{name}, line {line}"
                if word == "if":
                    branches = [(expression(rest), [])]
                    here.append(("if", branches, where))
                    stack.append(("if", branches[-1][1], branches))
                elif word in ("elif", "else"):
                    if stack[-1][0] != "if":
                        raise TemplateError(f"{where}: {word} without an if")
                    branches = stack.pop()[2]
                    branches.append((expression(rest) if word == "elif" else ast.Constant(True), []))
                    stack.append(("if", branches[-1][1], branches))
                elif word == "for":
                    item, found, source = rest.partition(" in ")
                    if not found:
                        raise TemplateError(f"{where}: write it like {{% for x in list %}}")
                    body = []
                    here.append(("for", item.strip(), expression(source), body, where))
                    stack.append(("for", body, None))
                elif word == "set":
                    item, _, source = rest.partition("=")
                    here.append(("set", item.strip(), expression(source), where))
                elif word == "include":
                    here.append(("include", expression(rest), where))
                elif word in ("endif", "endfor"):
                    if stack[-1][0] != word[3:]:
                        raise TemplateError(f"{where}: {word} closes nothing")
                    stack.pop()
                else:
                    raise TemplateError(f"{where}: unknown tag {word!r}")
            elif token and not token.startswith("{#"):
                here.append(("text", token))
            line += token.count("\n")
        if len(stack) > 1:
            raise TemplateError(f"{name}: an {stack[-1][0]!r} is never closed")
        return stack[0][1]

    def _run(self, steps, scope, out):
        for step in steps:
            kind, where = step[0], step[-1]
            if kind == "text":
                out.append(step[1])
                continue
            try:
                if kind == "print":
                    out.append(printed(value_of(step[1], scope), step[2]))
                elif kind == "if":
                    body = next((body for test, body in step[1] if value_of(test, scope)), None)
                    if body:
                        self._run(body, scope, out)
                elif kind == "for":
                    items = list(value_of(step[2], scope))
                    for i, item in enumerate(items):
                        loop = {"index": i + 1, "first": i == 0, "last": i == len(items) - 1, "length": len(items)}
                        self._run(step[3], {**scope, step[1]: item, "loop": loop}, out)
                elif kind == "set":
                    scope[step[1]] = value_of(step[2], scope)
                elif kind == "include":
                    self._run(self._load(value_of(step[1], scope)), dict(scope), out)
            except TemplateError as e:
                raise TemplateError(str(e) if "line " in str(e) else f"{where}: {e}") from None
            except Exception as e:
                raise TemplateError(f"{where}: {type(e).__name__}: {e}") from None
