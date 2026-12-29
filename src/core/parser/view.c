#include "internal.h"

#include <stdbool.h>
#include <string.h>

/*
 * Views: markup the compiler keeps in step with the machine.
 *
 *   view { <span>Name: {name}</span> <input on:input={input}> }
 *
 * in a machine's block is its view, and
 *
 *   view(status) { <p>Saving…</p> }
 *
 * in a state is a part of it, there only while the machine is in that
 * state, which goes where the view has {part(status)}.
 *
 * Markup is read a character at a time, not in tokens: elements, their
 * attributes, text, and {...}, which is a context key or a part. The view
 * ends at the } that closes its block.
 */

// The elements HTML gives no closing tag.
static const char* const void_elements[] = {
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", NULL
};

static bool is_void(const char* tag) {
  for(size_t i = 0; void_elements[i] != NULL; i++) {
    if(strcmp(void_elements[i], tag) == 0) {
      return true;
    }
  }
  return false;
}

// The next character, which is not read yet.
static char peek(const Parser* parser) {
  return parser_peek(parser);
}

// Read the next character, keeping the line and column right.
static char take(Parser* parser) {
  char c = parser_next(parser);
  if(c == '\n') {
    parser_advance_line(parser);
  } else {
    parser_advance_column(parser);
  }
  return c;
}

static bool at_end(const Parser* parser) {
  return parser->index + 1 >= parser->source_len;
}

static void skip_space(Parser* parser) {
  while(!at_end(parser) && (peek(parser) == ' ' || peek(parser) == '\n' || peek(parser) == '\t' || peek(parser) == '\r')) {
    take(parser);
  }
}

static bool is_name_char(char c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == ':' || c == '.';
}

static bool is_identifier_char(char c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
}

// The run of characters that pred accepts, from the next one, as an arena
// string. Empty if there are none.
static const char* take_while(Parser* parser, bool (*pred)(char)) {
  size_t start = parser->index + 1;
  while(!at_end(parser) && pred(peek(parser))) {
    take(parser);
  }
  return arena_strndup(parser->arena, parser->source + start, parser->index + 1 - start);
}

static ViewNode* new_node(Parser* parser, ViewNodeType type) {
  ViewNode* node = ARENA_NEW(parser->arena, ViewNode);
  node->type = type;
  return node;
}

// The text between tags, as JSX keeps it: whitespace at the start and end
// of each line goes, as do lines with nothing else on them, and the lines
// that are left are joined with a space. Whitespace within a line stays,
// so `Name: {name}` keeps its space. NULL if nothing is left.
static bool is_blank(char c) {
  return c == ' ' || c == '\t' || c == '\r';
}

// The part of the line at raw[start, end) that is kept: trimmed at its
// start unless it is the first line, and at its end unless it is the last.
static void trim_line(const char* raw, size_t* start, size_t* end, bool first, bool last) {
  if(!first) {
    while(*start < *end && is_blank(raw[*start])) {
      (*start)++;
    }
  }
  if(!last) {
    while(*end > *start && is_blank(raw[*end - 1])) {
      (*end)--;
    }
  }
}

static const char* clean_text(Parser* parser, const char* raw, size_t length) {
  StrBuilder* text = str_builder_create();
  bool pending_space = false;
  size_t start = 0;
  for(size_t i = 0; i <= length; i++) {
    if(i < length && raw[i] != '\n') {
      continue;
    }
    size_t line_start = start;
    size_t line_end = i;
    trim_line(raw, &line_start, &line_end, start == 0, i == length);
    if(line_end > line_start) {
      if(pending_space) {
        str_builder_add_char(text, ' ');
      }
      for(size_t j = line_start; j < line_end; j++) {
        str_builder_add_char(text, raw[j]);
      }
      pending_space = true;
    }
    start = i + 1;
  }
  const char* result = str_builder_peek(text)[0] != '\0' ? arena_strdup(parser->arena, str_builder_peek(text)) : NULL;
  str_builder_destroy(text);
  return result;
}

// What a binding in braces is: a key, a path from one, a key negated,
// a state, is(state) or is(key, state), or a literal, which never changes.
typedef struct Binding {
  // The key, or NULL for a literal or is.
  const char* key;
  PathStep* path;
  bool negate;
  LiteralExpression* literal;
  IsExpression* is;
} Binding;

static bool is_digit(char c) {
  return c >= '0' && c <= '9';
}

// A string in a binding, from its opening quote, which is next.
static LiteralExpression* consume_string(Parser* parser) {
  size_t start = parser->index + 1;
  char quote = take(parser);
  while(!at_end(parser) && peek(parser) != quote && peek(parser) != '\n') {
    if(take(parser) == '\\' && !at_end(parser) && peek(parser) != '\n') {
      take(parser);
    }
  }
  if(at_end(parser) || peek(parser) != quote) {
    parser_error_back(parser, 0, "This string has no closing quote. A string ends on the line it starts on.");
    return NULL;
  }
  take(parser);
  const char* text = arena_strndup(parser->arena, parser->source + start, parser->index + 1 - start);
  const char* value = parser_string_value(parser, text, parser->index + 1 - start);
  if(value == NULL) {
    return NULL;
  }
  LiteralExpression* literal = expression_create_literal(parser->arena, LITERAL_STRING);
  literal->text = text;
  literal->string = value;
  return literal;
}

// A number in a binding, from its first character, a - or a digit.
static LiteralExpression* consume_number(Parser* parser) {
  size_t start = parser->index + 1;
  take(parser);
  bool fraction = false;
  while(!at_end(parser)) {
    char c = peek(parser);
    if(is_digit(c)) {
      take(parser);
    } else if(c == '.' && !fraction && parser->index + 2 < parser->source_len && is_digit(parser->source[parser->index + 2])) {
      fraction = true;
      take(parser);
    } else {
      break;
    }
  }
  const char* text = arena_strndup(parser->arena, parser->source + start, parser->index + 1 - start);
  if(!is_digit(text[text[0] == '-' ? 1 : 0])) {
    parser_report_operator_char(parser, '-', 0);
    return NULL;
  }
  if(!parser_number_is_valid(text)) {
    parser_error_back(parser, 0, "A number has no leading zeros: write 7, not 07.");
    return NULL;
  }
  LiteralExpression* literal = expression_create_literal(parser->arena, LITERAL_NUMBER);
  literal->text = text;
  return literal;
}

// The end of a binding, its }, which is read. Anything else is an error,
// which says why when it is an operator.
static ParseStatus consume_binding_end(Parser* parser, const char* help) {
  skip_space(parser);
  if(peek(parser) == '}') {
    take(parser);
    return PARSE_OK;
  }
  if(at_end(parser)) {
    parser_error_back(parser, 0, help);
    return PARSE_FATAL;
  }
  char c = take(parser);
  if(c == '(') {
    parser_error_back(parser, 0,
      "Lucy names values but never computes them: a view shows keys, and calls nothing. Name a function in the host, and assign what it returns to a key.");
  } else if(c == '!' || c == '=') {
    parser_report_operator_char(parser, '<', 0);
  } else if(!parser_report_operator_char(parser, c, 0)) {
    parser_error_back(parser, 0, help);
  }
  return PARSE_FATAL;
}

// What is in braces, from after the {, up to the } that ends it, which is
// read too: a key, a path, is(...), any of them with a ! before, or a
// literal. help is the error for anything else.
static ParseStatus consume_binding(Parser* parser, Binding* binding, const char* help) {
  skip_space(parser);
  char c = peek(parser);
  if(c == '\'' || c == '"' || c == '-' || is_digit(c)) {
    binding->literal = c == '\'' || c == '"' ? consume_string(parser) : consume_number(parser);
    if(binding->literal == NULL) {
      return PARSE_FATAL;
    }
    return consume_binding_end(parser, help);
  }
  if(c == '!') {
    take(parser);
    skip_space(parser);
    binding->negate = true;
  }
  const char* name = take_while(parser, is_identifier_char);
  if(name[0] == '\0' || is_digit(name[0])) {
    if(binding->negate) {
      parser_error_back(parser, 0, "! goes on a key or a path, as in hidden={!done}.");
    } else if(at_end(parser) || !parser_report_operator_char(parser, peek(parser), 0)) {
      parser_error_back(parser, 0, help);
    }
    return PARSE_FATAL;
  }
  if(parser_at_is(parser, name)) {
    binding->is = parser_consume_is(parser);
    if(binding->is == NULL) {
      return PARSE_FATAL;
    }
    return consume_binding_end(parser, help);
  }
  LiteralExpression* literal = parser_keyword_literal(parser, name);
  if(literal != NULL) {
    if(binding->negate) {
      parser_error_back(parser, 0, "! goes on a key or a path, not on a literal: write the value you mean.");
      return PARSE_FATAL;
    }
    binding->literal = literal;
    return consume_binding_end(parser, help);
  }
  if(strcmp(name, "context") == 0 && peek(parser) == '.') {
    parser_error_back(parser, 0, "A view names a key as it is, as in {name}, not {context.name}.");
    return PARSE_FATAL;
  }
  if(strcmp(name, "event") == 0 && peek(parser) == '.') {
    parser_error_back(parser, 0, "A view shows the context, which has no event in it. Assign what the event carries to a key, and show the key.");
    return PARSE_FATAL;
  }
  binding->key = name;
  PathStep** tail = &binding->path;
  while(peek(parser) == '.') {
    take(parser);
    const char* step_name = take_while(parser, is_identifier_char);
    if(step_name[0] == '\0' || is_digit(step_name[0])) {
      parser_error_back(parser, 0, "Expected a name after the dot. A path is names, as in {user.name}.");
      return PARSE_FATAL;
    }
    PathStep* step = ARENA_NEW(parser->arena, PathStep);
    step->name = step_name;
    *tail = step;
    tail = &step->next;
  }
  return consume_binding_end(parser, help);
}

// Characters as HTML text, or, with attribute, as an attribute's value in
// double quotes.
static void add_escaped(StrBuilder* sb, const char* text, bool attribute) {
  for(const char* c = text; *c != '\0'; c++) {
    switch(*c) {
      case '&': str_builder_add_str(sb, "&amp;"); break;
      case '<': str_builder_add_str(sb, "&lt;"); break;
      case '>': str_builder_add_str(sb, "&gt;"); break;
      case '"': str_builder_add_str(sb, attribute ? "&quot;" : "\""); break;
      // A line break, from a string's \n, as the markup is one line of
      // JavaScript.
      case '\n': str_builder_add_str(sb, "&#10;"); break;
      default: str_builder_add_char(sb, *c); break;
    }
  }
}

// A literal as it shows: a string's value, a number as written, true and
// false as words. NULL for null, which shows nothing.
static const char* literal_shown(const LiteralExpression* literal) {
  switch(literal->kind) {
    case LITERAL_STRING:
      return literal->string;
    case LITERAL_NULL:
      return NULL;
    case LITERAL_NUMBER:
    case LITERAL_TRUE:
    case LITERAL_FALSE:
      break;
  }
  return literal->text;
}

// {key}, {user.name}, {!done}, {part(name)}, or a literal, which is text
// like any other: from after the {.
static ParseStatus consume_value(Parser* parser, ViewNode** out) {
  static const char* const help =
    "Expected a key of the context, as in {name}, a path, as in {user.name}, a literal, as in {'text'}, a state, as in {is(running)}, or a part, as in {part(name)}.";
  skip_space(parser);
  size_t mark = parser->index;
  const char* name = take_while(parser, is_identifier_char);
  if(strcmp(name, "part") == 0 && peek(parser) == '(') {
    take(parser);
    skip_space(parser);
    const char* part = take_while(parser, is_identifier_char);
    skip_space(parser);
    if(part[0] == '\0' || peek(parser) != ')') {
      parser_error(parser, "A part is named in parentheses, as in {part(status)}.");
      return PARSE_FATAL;
    }
    take(parser);
    ViewNode* node = new_node(parser, VIEW_PART);
    node->name = part;
    if(consume_binding_end(parser, "Expected a } after the part.") == PARSE_FATAL) {
      return PARSE_FATAL;
    }
    *out = node;
    return PARSE_OK;
  }
  // Read it again as a binding.
  parser_rewind(parser, parser->index - mark);
  Binding binding = { 0 };
  if(consume_binding(parser, &binding, help) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(binding.literal != NULL) {
    // Constant, so it is text of the markup.
    const char* shown = literal_shown(binding.literal);
    if(shown == NULL || shown[0] == '\0') {
      *out = NULL;
      return PARSE_OK;
    }
    StrBuilder* sb = str_builder_create();
    add_escaped(sb, shown, false);
    ViewNode* node = new_node(parser, VIEW_TEXT);
    node->text = arena_strdup(parser->arena, str_builder_peek(sb));
    str_builder_destroy(sb);
    *out = node;
    return PARSE_OK;
  }
  ViewNode* node = new_node(parser, VIEW_VALUE);
  node->name = binding.key;
  node->path = binding.path;
  node->negate = binding.negate;
  node->is = binding.is;
  *out = node;
  return PARSE_OK;
}

// A character as UTF-8.
static void add_utf8(StrBuilder* sb, unsigned long code) {
  if(code < 0x80) {
    str_builder_add_char(sb, (char)code);
  } else if(code < 0x800) {
    str_builder_add_char(sb, (char)(0xC0 | (code >> 6)));
    str_builder_add_char(sb, (char)(0x80 | (code & 0x3F)));
  } else if(code < 0x10000) {
    str_builder_add_char(sb, (char)(0xE0 | (code >> 12)));
    str_builder_add_char(sb, (char)(0x80 | ((code >> 6) & 0x3F)));
    str_builder_add_char(sb, (char)(0x80 | (code & 0x3F)));
  } else {
    str_builder_add_char(sb, (char)(0xF0 | (code >> 18)));
    str_builder_add_char(sb, (char)(0x80 | ((code >> 12) & 0x3F)));
    str_builder_add_char(sb, (char)(0x80 | ((code >> 6) & 0x3F)));
    str_builder_add_char(sb, (char)(0x80 | (code & 0x3F)));
  }
}

// The & that is next, added to text: as the character a reference names,
// one of the named references attributes commonly use or a numeric one,
// or as itself when it doesn't start a reference. Another named reference
// is an error, as the browser's text of it can't be known here.
static ParseStatus consume_reference(Parser* parser, StrBuilder* text) {
  static const struct {
    const char* name;
    unsigned long code;
  } named[] = {
    { "amp", '&' }, { "lt", '<' }, { "gt", '>' }, { "quot", '"' }, { "apos", '\'' }, { "nbsp", 0xA0 },
  };
  size_t start = parser->index + 1;
  // An & that doesn't start a reference, as in a URL's ?a=1&b=2, is
  // itself, as in HTML.
  size_t end = start + 1;
  while(end < parser->source_len && (is_identifier_char(parser->source[end]) || parser->source[end] == '#')) {
    end++;
  }
  if(end == start + 1 || end >= parser->source_len || parser->source[end] != ';') {
    str_builder_add_char(text, take(parser));
    return PARSE_OK;
  }
  take(parser);
  char name[16];
  size_t len = 0;
  while(!at_end(parser) && peek(parser) != ';' && len < sizeof(name) - 1 &&
        (is_identifier_char(peek(parser)) || peek(parser) == '#')) {
    name[len++] = take(parser);
  }
  name[len] = '\0';
  if(at_end(parser) || peek(parser) != ';') {
    parser_error_back(parser, parser->index + 1 - start, "This character reference is longer than any this compiler knows.");
    return PARSE_FATAL;
  }
  take(parser);
  if(name[0] == '#') {
    bool hex = name[1] == 'x' || name[1] == 'X';
    unsigned long code = 0;
    size_t digits = 0;
    for(const char* c = name + (hex ? 2 : 1); *c != '\0'; c++, digits++) {
      int value = is_digit(*c) ? *c - '0'
                  : hex && *c >= 'a' && *c <= 'f' ? *c - 'a' + 10
                  : hex && *c >= 'A' && *c <= 'F' ? *c - 'A' + 10
                                                  : -1;
      if(value < 0 || code > 0x10FFFF) {
        digits = 0;
        break;
      }
      code = code * (hex ? 16u : 10u) + (unsigned long)value;
    }
    if(digits == 0 || code == 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) {
      parser_error_backf(parser, parser->index + 1 - start, "&%s; isn't a character this compiler can write.", name);
      return PARSE_FATAL;
    }
    add_utf8(text, code);
    return PARSE_OK;
  }
  for(size_t i = 0; i < sizeof(named) / sizeof(named[0]); i++) {
    if(strcmp(named[i].name, name) == 0) {
      add_utf8(text, named[i].code);
      return PARSE_OK;
    }
  }
  parser_error_backf(parser, parser->index + 1 - start,
    "&%s; isn't one of the references an attribute with bindings can have (&amp; &lt; &gt; &quot; &apos; &nbsp;, or a number like &#169;): write the character itself.",
    name);
  return PARSE_FATAL;
}

// The piece of text gathered so far, as a part of a mixed attribute.
static AttributePart** flush_text(Parser* parser, StrBuilder* text, AttributePart** tail) {
  if(str_builder_peek(text)[0] == '\0') {
    return tail;
  }
  AttributePart* part = ARENA_NEW(parser->arena, AttributePart);
  part->text = arena_strdup(parser->arena, str_builder_peek(text));
  str_builder_clear(text);
  *tail = part;
  return &part->next;
}

// A quoted value with a { in it, from after its opening quote, up to and
// including the closing one: text with bindings in it, class="cell
// cell--{status}". Each binding is a key, a path or a literal, which is
// folded into the text. Without a key or a path left, it is a value as
// any other, escaped as the markup has it.
static ParseStatus consume_mixed(Parser* parser, ViewNode* element, ViewAttribute* attribute, char quote) {
  static const char* const help =
    "An attribute's text can show a key, as in class=\"tab {kind}\", a path, as in href=\"/u/{user.id}\", or a literal.";
  StrBuilder* text = str_builder_create();
  AttributePart** tail = &attribute->parts;
  size_t start = parser->index;
  ParseStatus status = PARSE_OK;
  for(;;) {
    if(at_end(parser)) {
      parser_error(parser, "This attribute's value has no closing quote.");
      status = PARSE_FATAL;
      break;
    }
    char c = peek(parser);
    if(c == quote) {
      take(parser);
      break;
    }
    if(c == '{') {
      size_t mark = parser->index;
      take(parser);
      Binding binding = { 0 };
      if(consume_binding(parser, &binding, help) == PARSE_FATAL) {
        status = PARSE_FATAL;
        break;
      }
      if(binding.is != NULL) {
        parser_error_back(parser, parser->index - mark,
          "is(...) is true or false, which an attribute's text would show as the word. Style what an attribute already says, as in aria-selected={is(js)} with [aria-selected=true] in the CSS, or keep a flag in a key.");
        status = PARSE_FATAL;
        break;
      }
      if(binding.negate) {
        parser_error_back(parser, parser->index - mark,
          "! makes true or false, which an attribute's text would show as the word. Bind the whole attribute, as in hidden={!open}, or assign the text to a key.");
        status = PARSE_FATAL;
        break;
      }
      if(binding.literal != NULL) {
        const char* shown = literal_shown(binding.literal);
        if(shown != NULL) {
          str_builder_add_str(text, shown);
        }
        continue;
      }
      tail = flush_text(parser, text, tail);
      AttributePart* part = ARENA_NEW(parser->arena, AttributePart);
      part->key = binding.key;
      part->path = binding.path;
      *tail = part;
      tail = &part->next;
      continue;
    }
    if(c == '&') {
      if(consume_reference(parser, text) == PARSE_FATAL) {
        status = PARSE_FATAL;
        break;
      }
      continue;
    }
    str_builder_add_char(text, take(parser));
  }
  if(status == PARSE_FATAL) {
    str_builder_destroy(text);
    return PARSE_FATAL;
  }
  tail = flush_text(parser, text, tail);
  bool bound = false;
  for(AttributePart* part = attribute->parts; part != NULL; part = part->next) {
    bound = bound || part->key != NULL;
  }
  if(!bound) {
    // Only text, which literals made: an attribute of the markup.
    str_builder_add_char(text, '"');
    if(attribute->parts != NULL) {
      add_escaped(text, attribute->parts->text, true);
    }
    str_builder_add_char(text, '"');
    attribute->value = arena_strdup(parser->arena, str_builder_peek(text));
    attribute->parts = NULL;
    str_builder_destroy(text);
    return PARSE_OK;
  }
  str_builder_destroy(text);
  const char* name = attribute->name;
  size_t back = parser->index - start + 1;
  if(strcmp(name, "checked") == 0 || strcmp(name, "selected") == 0 || strcmp(name, "indeterminate") == 0) {
    parser_error_backf(parser, back, "%s is on or off, so it can't have text around a binding: bind it to a key, as in %s={on}.", name, name);
    return PARSE_FATAL;
  }
  if(strcmp(name, "value") == 0 && (strcmp(element->name, "textarea") == 0 || strcmp(element->name, "select") == 0)) {
    parser_error_backf(parser, back, "A <%s>'s value is bound to a key, as in value={text}, and can't have text around it.", element->name);
    return PARSE_FATAL;
  }
  return PARSE_OK;
}

// Whether an attribute writes true and false as words, as its value is a
// string that means something either way: aria- and data- attributes.
static bool is_word_attribute(const char* name) {
  return strncmp(name, "aria-", 5) == 0 || strncmp(name, "data-", 5) == 0;
}

// The attributes of an element, up to and including its > or />.
// *self_closing says which.
static ParseStatus consume_attributes(Parser* parser, ViewNode* element, bool* self_closing) {
  ViewAttribute** tail = &element->attributes;
  for(;;) {
    skip_space(parser);
    if(at_end(parser)) {
      parser_error_backf(parser, 0, "Expected a > to end the <%s> tag.", element->name);
      return PARSE_FATAL;
    }
    char c = peek(parser);
    if(c == '>') {
      take(parser);
      *self_closing = false;
      return PARSE_OK;
    }
    if(c == '/') {
      take(parser);
      if(peek(parser) != '>') {
        parser_error(parser, "Expected a > after the /.");
        return PARSE_FATAL;
      }
      take(parser);
      *self_closing = true;
      return PARSE_OK;
    }
    size_t attribute_start = parser->index + 1;
    const char* name = take_while(parser, is_name_char);
    if(name[0] == '\0') {
      parser_error_backf(parser, 0, "Expected the name of an attribute of <%s>.", element->name);
      return PARSE_FATAL;
    }
    ViewAttribute* attribute = ARENA_NEW(parser->arena, ViewAttribute);
    attribute->name = name;
    attribute->start = attribute_start;
    bool event = strncmp(name, "on:", 3) == 0;
    if(event) {
      attribute->dom_event = name + 3;
      if(attribute->dom_event[0] == '\0') {
        parser_error(parser, "An event attribute names the DOM event after on:, as in on:click={remove}.");
        return PARSE_FATAL;
      }
    }
    // Names with a colon are Lucy's: on:, set: and ref:. Any other prefix
    // is HTML's, as SVG's xlink:href is.
    if(strncmp(name, "set:", 4) == 0) {
      if(strcmp(name + 4, "html") != 0) {
        parser_error_backf(parser, parser->index - attribute_start + 1,
          "set: is Lucy's, and set:html={key} is the only one: it shows a key's HTML. To bind an attribute, write %s={key}.",
          name[4] != '\0' ? name + 4 : "name");
        return PARSE_FATAL;
      }
      for(const ViewAttribute* other = element->attributes; other != NULL; other = other->next) {
        if(other->html) {
          parser_error_back(parser, parser->index - attribute_start + 1, "This element has set:html already.");
          return PARSE_FATAL;
        }
      }
      attribute->html = true;
    }
    if(strncmp(name, "ref:", 4) == 0) {
      const char* ref = name + 4;
      bool valid = ref[0] != '\0' && !is_digit(ref[0]);
      for(const char* ch = ref; *ch != '\0'; ch++) {
        valid = valid && is_identifier_char(*ch);
      }
      if(!valid) {
        parser_error_back(parser, parser->index - attribute_start + 1,
          "A ref is named after ref:, with a name a host function reads it by: <textarea ref:editor> is refs.editor.");
        return PARSE_FATAL;
      }
      attribute->ref = ref;
    }
    skip_space(parser);
    if(attribute->ref != NULL && peek(parser) == '=') {
      parser_error_backf(parser, parser->index - attribute_start + 1,
        "A ref names its element and has no value: write <%s %s>, and host functions get the element as refs.%s.",
        element->name, name, attribute->ref);
      return PARSE_FATAL;
    }
    if(attribute->html && peek(parser) != '=') {
      parser_error_back(parser, parser->index - attribute_start + 1,
        "set:html shows the HTML a key holds, as in set:html={code}.");
      return PARSE_FATAL;
    }
    if(peek(parser) == '=') {
      take(parser);
      skip_space(parser);
      char quote = peek(parser);
      if(attribute->html && quote != '{') {
        parser_error_back(parser, parser->index - attribute_start + 1,
          "set:html takes a key or a path, as in set:html={code}, not text: markup that never changes goes in the view itself.");
        return PARSE_FATAL;
      }
      if(quote == '{') {
        size_t mark = parser->index + 1;
        take(parser);
        if(event) {
          skip_space(parser);
          const char* value = take_while(parser, is_identifier_char);
          skip_space(parser);
          if(value[0] == '\0' || peek(parser) != '}') {
            parser_error(parser, "An event attribute sends a Lucy event, as in on:click={remove}.");
            return PARSE_FATAL;
          }
          take(parser);
          attribute->event = value;
        } else {
          Binding binding = { 0 };
          if(consume_binding(parser, &binding,
               attribute->html ? "set:html takes a key or a path, as in set:html={code}."
                               : "An attribute shows a key of the context, as in value={name}, a path, as in title={user.name}, or a literal, as in hidden={true}.") == PARSE_FATAL) {
            return PARSE_FATAL;
          }
          if(attribute->html && binding.literal != NULL) {
            parser_error_back(parser, parser->index - mark,
              "set:html takes a key or a path, not a literal: markup that never changes goes in the view itself.");
            return PARSE_FATAL;
          }
          if(attribute->html && binding.is != NULL) {
            parser_error_back(parser, parser->index - mark,
              "set:html takes a key or a path. is(...) is true or false, which isn't HTML.");
            return PARSE_FATAL;
          }
          if(attribute->html && binding.negate) {
            parser_error_back(parser, parser->index - mark,
              "set:html takes a key or a path. ! makes true or false, which isn't HTML.");
            return PARSE_FATAL;
          }
          if(binding.literal != NULL) {
            // Constant, so it is an attribute of the markup: there for
            // true and as written for a string or a number, and left out
            // for false and null.
            if(strcmp(name, "indeterminate") == 0) {
              parser_error_back(parser, 0, "HTML has no indeterminate attribute, so it can't be a literal: bind it to a key, which sets the property.");
              return PARSE_FATAL;
            }
            LiteralKind kind = binding.literal->kind;
            if(is_word_attribute(name) && (kind == LITERAL_TRUE || kind == LITERAL_FALSE)) {
              // aria- and data- attributes are strings, so true and false
              // are written as the words.
              attribute->value = kind == LITERAL_TRUE ? "\"true\"" : "\"false\"";
            } else if(kind == LITERAL_FALSE || kind == LITERAL_NULL) {
              continue;
            } else if(kind != LITERAL_TRUE) {
              StrBuilder* sb = str_builder_create();
              str_builder_add_char(sb, '"');
              add_escaped(sb, literal_shown(binding.literal), true);
              str_builder_add_char(sb, '"');
              attribute->value = arena_strdup(parser->arena, str_builder_peek(sb));
              str_builder_destroy(sb);
            }
          } else {
            attribute->key = binding.key;
            attribute->path = binding.path;
            attribute->negate = binding.negate;
            attribute->is = binding.is;
          }
        }
      } else if(quote == '"' || quote == '\'') {
        if(event) {
          parser_error(parser, "An event attribute sends a Lucy event, named in braces: on:click={remove}.");
          return PARSE_FATAL;
        }
        size_t start = parser->index + 1;
        take(parser);
        // A { before the closing quote makes it text with bindings in it.
        bool mixed = false;
        for(size_t i = parser->index + 1; i < parser->source_len && parser->source[i] != quote; i++) {
          if(parser->source[i] == '{') {
            mixed = true;
            break;
          }
        }
        if(mixed) {
          if(consume_mixed(parser, element, attribute, quote) == PARSE_FATAL) {
            return PARSE_FATAL;
          }
          *tail = attribute;
          tail = &attribute->next;
          continue;
        }
        while(!at_end(parser) && peek(parser) != quote) {
          take(parser);
        }
        if(at_end(parser)) {
          parser_error(parser, "This attribute's value has no closing quote.");
          return PARSE_FATAL;
        }
        take(parser);
        attribute->value = arena_strndup(parser->arena, parser->source + start, parser->index + 1 - start);
      } else {
        parser_error_backf(parser, 0, "Expected a quoted value for the attribute %s.", name);
        return PARSE_FATAL;
      }
    } else if(event) {
      parser_error(parser, "An event attribute sends a Lucy event, as in on:click={remove}.");
      return PARSE_FATAL;
    }
    *tail = attribute;
    tail = &attribute->next;
  }
}

static ParseStatus consume_nodes(Parser* parser, const char* closing, ViewNode** out);

static const char* concat(Parser* parser, const char* a, const char* b) {
  size_t a_len = strlen(a);
  size_t b_len = strlen(b);
  char* joined = arena_alloc(parser->arena, a_len + b_len + 1);
  memcpy(joined, a, a_len);
  memcpy(joined + a_len, b, b_len + 1);
  return joined;
}

// <!-- ... -->, from after the <!--.
static ParseStatus skip_comment(Parser* parser) {
  while(!at_end(parser)) {
    char c = take(parser);
    if(c == '-' && peek(parser) == '-') {
      take(parser);
      if(peek(parser) == '>') {
        take(parser);
        return PARSE_OK;
      }
    }
  }
  parser_error(parser, "This comment has no -->.");
  return PARSE_FATAL;
}

// A textarea doesn't read a value attribute: its text is its value. So a
// value written in the markup, value="text" or value={'text'}, becomes its
// text, in place of any it had. (A value bound to a key is set as the
// property, and rendered as the text on a server.)
static void move_textarea_value(Parser* parser, ViewNode* element) {
  for(ViewAttribute** link = &element->attributes; *link != NULL; link = &(*link)->next) {
    ViewAttribute* attribute = *link;
    if(strcmp(attribute->name, "value") != 0 || attribute->key != NULL || attribute->is != NULL || attribute->event != NULL) {
      continue;
    }
    *link = attribute->next;
    element->child = NULL;
    // The value is in its quotes, escaped as an attribute's is, which is
    // also right for text.
    size_t len = attribute->value != NULL ? strlen(attribute->value) : 0;
    if(len > 2) {
      ViewNode* text = new_node(parser, VIEW_TEXT);
      text->text = arena_strndup(parser->arena, attribute->value + 1, len - 2);
      element->child = text;
    }
    return;
  }
}

// Whether text is only whitespace.
static bool is_space_only(const char* text) {
  for(const char* c = text; *c != '\0'; c++) {
    if(*c != ' ' && *c != '\t' && *c != '\r' && *c != '\n') {
      return false;
    }
  }
  return true;
}

// An element with set:html={key}, whose content is the key's: it has to
// be empty in the view, and have content to set. A space alone inside it
// is dropped, as it would be replaced.
static ParseStatus check_html(Parser* parser, ViewNode* element) {
  const ViewAttribute* html = NULL;
  for(const ViewAttribute* attribute = element->attributes; attribute != NULL; attribute = attribute->next) {
    if(attribute->html) {
      html = attribute;
    }
  }
  if(html == NULL) {
    return PARSE_OK;
  }
  size_t back = parser->index - html->start + 1;
  const char* tag = element->name;
  if(is_void(tag)) {
    parser_error_backf(parser, back,
      "<%s> has no content, so it can't have set:html. Put it on an element that has, as in <div set:html={html}></div>.", tag);
    return PARSE_FATAL;
  }
  if(strcmp(tag, "textarea") == 0) {
    parser_error_back(parser, back,
      "A <textarea>'s content is its value, which is text: bind it with value={text}, not set:html.");
    return PARSE_FATAL;
  }
  if(strcmp(tag, "select") == 0) {
    parser_error_back(parser, back,
      "A <select>'s content is its options, chosen by its value: write the options in the view, and bind value={key}, not set:html.");
    return PARSE_FATAL;
  }
  if(element->child != NULL && element->child->next == NULL && element->child->type == VIEW_TEXT &&
     is_space_only(element->child->text)) {
    element->child = NULL;
  }
  if(element->child != NULL) {
    parser_error_backf(parser, back,
      "The key's HTML is all of the <%s>'s content, so it is empty in the view: write <%s set:html={...}></%s>, and put anything else beside it.",
      tag, tag, tag);
    return PARSE_FATAL;
  }
  return PARSE_OK;
}

// An element, from after its <.
static ParseStatus consume_element(Parser* parser, ViewNode** out) {
  const char* tag = take_while(parser, is_name_char);
  if(tag[0] == '\0') {
    parser_error(parser, "Expected the name of an element after the <.");
    return PARSE_FATAL;
  }
  ViewNode* element = new_node(parser, VIEW_ELEMENT);
  element->name = tag;
  bool self_closing = false;
  if(consume_attributes(parser, element, &self_closing) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(!self_closing && !is_void(tag)) {
    if(consume_nodes(parser, tag, &element->child) == PARSE_FATAL) {
      return PARSE_FATAL;
    }
  }
  if(strcmp(tag, "textarea") == 0) {
    move_textarea_value(parser, element);
  }
  if(check_html(parser, element) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  *out = element;
  return PARSE_OK;
}

// The nodes up to </closing>, which is read too, or, for closing NULL, up
// to the } that ends the view, which is read too.
static ParseStatus consume_nodes(Parser* parser, const char* closing, ViewNode** out) {
  ViewNode** tail = out;
  ViewNode* last = NULL;
  for(;;) {
    if(at_end(parser)) {
      if(closing != NULL) {
        parser_error_backf(parser, 0, "Expected a </%s> to close the <%s>.", closing, closing);
      } else {
        parser_error(parser, "Expected a } to end the view.");
      }
      return PARSE_FATAL;
    }
    char c = peek(parser);
    ViewNode* node = NULL;
    size_t node_start = parser->index + 1;
    if(c == '}') {
      if(closing != NULL) {
        parser_error_backf(parser, 0, "Expected a </%s> to close the <%s> before the end of the view.", closing, closing);
        return PARSE_FATAL;
      }
      take(parser);
      return PARSE_OK;
    } else if(c == '<') {
      take(parser);
      if(peek(parser) == '/') {
        take(parser);
        const char* tag = take_while(parser, is_name_char);
        skip_space(parser);
        if(peek(parser) != '>') {
          parser_error(parser, "Expected a > to end the closing tag.");
          return PARSE_FATAL;
        }
        take(parser);
        if(closing == NULL || strcmp(tag, closing) != 0) {
          if(closing == NULL) {
            parser_error_backf(parser, 0, "</%s> closes an element that isn't open.", tag);
          } else {
            parser_error_backf(parser, 0, "</%s> where </%s> was expected.", tag, closing);
          }
          return PARSE_FATAL;
        }
        return PARSE_OK;
      }
      if(peek(parser) == '!') {
        take(parser);
        if(take(parser) != '-' || take(parser) != '-') {
          parser_error(parser, "Expected a comment, <!-- like this -->.");
          return PARSE_FATAL;
        }
        if(skip_comment(parser) == PARSE_FATAL) {
          return PARSE_FATAL;
        }
        continue;
      }
      if(consume_element(parser, &node) == PARSE_FATAL) {
        return PARSE_FATAL;
      }
    } else if(c == '{') {
      if(closing != NULL && strcmp(closing, "textarea") == 0) {
        // A textarea's text is raw: the markers a binding needs would show
        // as text in it.
        parser_error_back(parser, 0, "A <textarea> shows a key through its value: write <textarea value={text}></textarea>, not <textarea>{text}</textarea>.");
        return PARSE_FATAL;
      }
      take(parser);
      if(consume_value(parser, &node) == PARSE_FATAL) {
        return PARSE_FATAL;
      }
      if(node == NULL) {
        // A literal that shows nothing.
        continue;
      }
    } else {
      size_t start = parser->index + 1;
      while(!at_end(parser) && peek(parser) != '<' && peek(parser) != '{' && peek(parser) != '}') {
        take(parser);
      }
      const char* text = clean_text(parser, parser->source + start, parser->index + 1 - start);
      if(text == NULL) {
        continue;
      }
      node = new_node(parser, VIEW_TEXT);
      node->text = text;
    }
    node->start = node_start;
    if(node->type == VIEW_TEXT && last != NULL && last->type == VIEW_TEXT) {
      // Text next to text, as a literal or a comment can leave it, is one
      // text node in the DOM, so it is one here.
      last->text = concat(parser, last->text, node->text);
      continue;
    }
    *tail = node;
    tail = &node->next;
    last = node;
  }
}

// The { that starts a view's block, and the view up to its }.
static ParseStatus consume_block(Parser* parser, ViewNode** out) {
  skip_space(parser);
  if(peek(parser) != '{') {
    parser_error(parser, "Expected a { to start the view.");
    return PARSE_FATAL;
  }
  take(parser);
  return consume_nodes(parser, NULL, out);
}

ParseStatus parser_consume_view(Parser* parser) {
  Node* node = parser->node;
  if(node == NULL || node->type != NODE_MACHINE || !((MachineNode*)node)->has_name) {
    parser_error(parser, "A view goes inside a machine { } block.");
    return PARSE_FATAL;
  }
  if(parser->machine_depth > 1) {
    parser_error(parser, "A view goes in the outermost machine, not in a machine nested in a state.");
    return PARSE_FATAL;
  }
  MachineNode* machine = (MachineNode*)node;
  if(machine->has_view) {
    parser_error(parser, "This machine already has a view.");
    return PARSE_FATAL;
  }
  machine->has_view = true;
  return consume_block(parser, &machine->view);
}

ParseStatus parser_consume_part(Parser* parser) {
  Node* node = parser->node;
  if(node == NULL || node->type != NODE_STATE) {
    parser_error(parser, "A part of a view goes in a state.");
    return PARSE_FATAL;
  }
  StateNode* state = (StateNode*)node;
  // Over the (.
  take(parser);
  skip_space(parser);
  const char* name = take_while(parser, is_identifier_char);
  skip_space(parser);
  if(name[0] == '\0' || peek(parser) != ')') {
    parser_error(parser, "A part of a view is named in parentheses, as in view(status) { ... }.");
    return PARSE_FATAL;
  }
  take(parser);
  if(state->part != NULL || state->part_name != NULL) {
    parser_error(parser, "This state already has a part of the view.");
    return PARSE_FATAL;
  }
  state->part_name = name;
  return consume_block(parser, &state->part);
}
