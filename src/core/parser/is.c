#include "internal.h"

#include <stdbool.h>
#include <string.h>

/*
 * is(state) and is(key, state): whether the machine is in a state, or the
 * machine kept in key is. A nested state is its dotted path, live.compiling.
 * It goes where a guard's test or a view's binding goes, and names a state:
 * it computes nothing, so ! goes before it, !is(running), and nothing else
 * goes with it.
 *
 * It is read a character at a time, as a view's markup is, so that a guard
 * (read in tokens) and a binding (read in characters) read it the same way.
 * Whether the key holds a machine, and whether the state exists, is checked
 * once the whole file is read (js/is.c).
 */

static const char* const is_help =
  "is names a state, as in is(running) or is(live.compiling), or the key of a machine this one keeps and its state, as in is(tabs, js).";

static char peek(const Parser* parser) {
  return parser_peek(parser);
}

static bool at_end(const Parser* parser) {
  return parser->index + 1 >= parser->source_len;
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

static void skip_space(Parser* parser) {
  while(!at_end(parser) && (peek(parser) == ' ' || peek(parser) == '\t')) {
    take(parser);
  }
}

static bool is_name_start(char c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_';
}

static bool is_name_char(char c) {
  return is_name_start(c) || (c >= '0' && c <= '9');
}

// A name, and any .name after it, from the next character. *start gets
// where it starts, and *dotted whether it has a dot. NULL if no name is
// next.
static const char* take_path(Parser* parser, size_t* start, bool* dotted) {
  *start = parser->index + 1;
  *dotted = false;
  if(at_end(parser) || !is_name_start(peek(parser))) {
    return NULL;
  }
  for(;;) {
    while(!at_end(parser) && is_name_char(peek(parser))) {
      take(parser);
    }
    if(at_end(parser) || peek(parser) != '.' || parser->index + 2 >= parser->source_len ||
       !is_name_start(parser->source[parser->index + 2])) {
      break;
    }
    *dotted = true;
    take(parser);
  }
  return arena_strndup(parser->arena, parser->source + *start, parser->index + 1 - *start);
}

// How far back from the cursor an error goes to point at offset.
static size_t back_to(const Parser* parser, size_t offset) {
  return parser->index - offset + 1;
}

// The first argument, name, is a key, as a comma follows it: report what
// makes it one that can't be.
static bool check_key(Parser* parser, const char* name, size_t start, bool dotted) {
  size_t back = back_to(parser, start);
  if(dotted) {
    const char* dot = strchr(name, '.');
    if(strncmp(name, "context.", 8) == 0 && strchr(dot + 1, '.') == NULL) {
      parser_error_backf(parser, back, "is takes the key that holds the machine: is(%s, ...), not is(%s, ...).", dot + 1, name);
    } else {
      parser_error_back(parser, back,
        "is takes the key of a machine this one keeps, as in is(tabs, js). A machine named by a path isn't one it keeps.");
    }
    return false;
  }
  if(strcmp(name, "self") == 0) {
    parser_error_back(parser, back, "A machine's own state is is(state), with no key, as in is(running).");
    return false;
  }
  if(strcmp(name, "parent") == 0) {
    parser_error_back(parser, back,
      "is takes the key of a machine this one keeps, not its parent's: a machine that needs to know its parent's state is sent an event.");
    return false;
  }
  return true;
}

bool parser_at_is(const Parser* parser, const char* word) {
  return word != NULL && strcmp(word, "is") == 0 && peek(parser) == '(';
}

IsExpression* parser_consume_is(Parser* parser) {
  // Over the (.
  take(parser);
  skip_space(parser);
  size_t first_start;
  bool first_dotted;
  const char* first = take_path(parser, &first_start, &first_dotted);
  if(first == NULL) {
    char c = at_end(parser) ? '\0' : take(parser);
    if(c == '!') {
      parser_error_back(parser, 1, "! goes before is, as in !is(running).");
    } else if(c == '\'' || c == '"') {
      parser_error_back(parser, 1, "is names a state as it is, not in quotes, as in is(running).");
    } else if(c == ')' || c == '\0' || !parser_report_operator_char(parser, c, 1)) {
      parser_error_back(parser, 1, is_help);
    }
    return NULL;
  }
  IsExpression* is = expression_create_is(parser->arena);
  is->state = first;
  is->state_start = first_start;
  skip_space(parser);
  if(!at_end(parser) && peek(parser) == ',') {
    if(!check_key(parser, first, first_start, first_dotted)) {
      return NULL;
    }
    is->key = first;
    is->key_start = first_start;
    take(parser);
    skip_space(parser);
    bool dotted;
    is->state = take_path(parser, &is->state_start, &dotted);
    if(is->state == NULL) {
      if(!at_end(parser)) {
        take(parser);
      }
      parser_error_back(parser, 1, is_help);
      return NULL;
    }
    skip_space(parser);
  }
  if(at_end(parser) || peek(parser) != ')') {
    char c = at_end(parser) ? '\0' : take(parser);
    if(c == '(') {
      parser_error_back(parser, 1, "Lucy names values but never computes them: is names a state, and calls nothing.");
    } else if(c == '=' || c == '!') {
      parser_report_operator_char(parser, '<', 1);
    } else if(c == ',' || c == '\0' || !parser_report_operator_char(parser, c, 1)) {
      parser_error_back(parser, 1, is_help);
    }
    return NULL;
  }
  take(parser);
  return is;
}
