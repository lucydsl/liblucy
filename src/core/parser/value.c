#include "internal.h"

#include <stdbool.h>
#include <string.h>

/*
 * Values: what an assign stores, what a spawn's block gives an input, the
 * data of a send. Lucy names a value but never computes one:
 *
 * - a literal: 'text' or "text", a number (0, -1, 2.5), true, false, null;
 * - a path: event.data, context.key, or deeper, event.data.done;
 * - self, parent;
 * - in the block of a spawn in each(...), item, the element, or a path
 *   from it, item.message;
 * - a function, one from `use` or a :symbol, called with the context and
 *   the event.
 *
 * Anything that computes (arithmetic, comparisons, && and ||, template
 * strings, calls with arguments) is an error that says to name a function
 * in the host instead. `!` on a path is allowed only where a boolean is
 * tested or shown: in a guard, and in a view's binding.
 */

static const char* const value_help =
  "A value is a string, a number, true, false, null, a path (event.data, context.name, event.data.done), self, parent, or a function: one from use, or a :symbol.";

static const char* const path_help =
  "A path starts at event.data or context, as in event.data.done or context.user.name.";

const char* parser_value_help(void) {
  return value_help;
}

static bool is_digit(char c) {
  return c >= '0' && c <= '9';
}

bool parser_number_is_valid(const char* word) {
  const char* digits = word[0] == '-' ? word + 1 : word;
  return !(digits[0] == '0' && is_digit(digits[1]));
}

LiteralExpression* parser_keyword_literal(Parser* parser, const char* word) {
  LiteralKind kind;
  if(strcmp(word, "true") == 0) {
    kind = LITERAL_TRUE;
  } else if(strcmp(word, "false") == 0) {
    kind = LITERAL_FALSE;
  } else if(strcmp(word, "null") == 0) {
    kind = LITERAL_NULL;
  } else {
    return NULL;
  }
  LiteralExpression* literal = expression_create_literal(parser->arena, kind);
  literal->text = word;
  return literal;
}

const char* parser_string_value(Parser* parser, const char* word, size_t back) {
  size_t len = strlen(word);
  StrBuilder* sb = str_builder_create();
  const char* error = NULL;
  for(size_t i = 1; i + 1 < len; i++) {
    char c = word[i];
    if(c != '\\') {
      str_builder_add_char(sb, c);
      continue;
    }
    char e = word[++i];
    switch(e) {
      case '\\':
      case '\'':
      case '"': {
        str_builder_add_char(sb, e);
        break;
      }
      case 'n': {
        str_builder_add_char(sb, '\n');
        break;
      }
      case 't': {
        str_builder_add_char(sb, '\t');
        break;
      }
      default: {
        error = "A string's escapes are \\n, \\t, \\\\, \\' and \\\". For anything else, put the character in the string as it is.";
        break;
      }
    }
  }
  const char* value = error == NULL ? arena_strdup(parser->arena, str_builder_peek(sb)) : NULL;
  str_builder_destroy(sb);
  if(error != NULL) {
    parser_error_back(parser, back, error);
  }
  return value;
}

LiteralExpression* parser_consume_literal(Parser* parser, TokenType token, const char* word) {
  switch(token) {
    case TOKEN_STRING: {
      if(parser->string_unclosed) {
        parser_error_back(parser, parser->token_len, "This string has no closing quote. A string ends on the line it starts on.");
        return NULL;
      }
      const char* value = parser_string_value(parser, word, parser->token_len);
      if(value == NULL) {
        return NULL;
      }
      LiteralExpression* literal = expression_create_literal(parser->arena, LITERAL_STRING);
      literal->text = word;
      literal->string = value;
      return literal;
    }
    case TOKEN_INTEGER:
    case TOKEN_NUMBER: {
      // JavaScript reads 07 as an old octal number, which a module can't
      // have; and 1.50 would be printed as written.
      if(!parser_number_is_valid(word)) {
        parser_error_back(parser, parser->token_len, "A number has no leading zeros: write 7, not 07.");
        return NULL;
      }
      LiteralExpression* literal = expression_create_literal(parser->arena, LITERAL_NUMBER);
      literal->text = word;
      return literal;
    }
    case TOKEN_IDENTIFIER: {
      return parser_keyword_literal(parser, word);
    }
    default: {
      return NULL;
    }
  }
}

static const char* const item_help =
  "item is the element of an each, so a path from it goes only in the block of the spawn in each(...), as in append(rows, each(context.items, spawn(row) { text = item.text })).";

Expression* parser_consume_path(Parser* parser, const char* owner) {
  MemberExpression* member = expression_create_member(parser->arena);
  member->owner = owner;
  bool context = strcmp(owner, "context") == 0;
  // In the block of a spawn in each(...), item.name is a path from the
  // element, with any name after it.
  bool item = strcmp(owner, "item") == 0;
  if(item && !parser->in_each) {
    parser_error_back(parser, parser->word_len, item_help);
    return NULL;
  }
  if(!context && !item && strcmp(owner, "event") != 0) {
    parser_error_back(parser, parser->word_len, parser->in_each ? "A path starts at event.data, context or item, as in item.name or context.user.name." : path_help);
    return NULL;
  }
  PathStep** tail = NULL;
  for(;;) {
    // Over the dot.
    parser_next(parser);
    TokenType token = parser_next_token(parser);
    if(token != TOKEN_IDENTIFIER && token != TOKEN_MEMBER_EXPRESSION) {
      parser_error_back(parser, parser->token_len, "Expected a name after the dot. A path is names, as in event.data.done.");
      return NULL;
    }
    const char* name = parser_take_word(parser);
    if(member->property == NULL) {
      if(!context && !item && strcmp(name, "data") != 0) {
        parser_error_back(parser, parser->word_len, path_help);
        return NULL;
      }
      IdentifierExpression* property = expression_create_identifier(parser->arena);
      property->name = name;
      member->property = (Expression*)property;
      tail = &member->rest;
    } else {
      PathStep* step = ARENA_NEW(parser->arena, PathStep);
      step->name = name;
      *tail = step;
      tail = &step->next;
    }
    if(token == TOKEN_IDENTIFIER) {
      return (Expression*)member;
    }
  }
}

Expression* parser_consume_value(Parser* parser, TokenType token, const char* word) {
  switch(token) {
    case TOKEN_MEMBER_EXPRESSION: {
      return parser_consume_path(parser, word);
    }
    case TOKEN_STRING:
    case TOKEN_INTEGER:
    case TOKEN_NUMBER: {
      return (Expression*)parser_consume_literal(parser, token, word);
    }
    case TOKEN_IDENTIFIER: {
      LiteralExpression* literal = parser_keyword_literal(parser, word);
      if(literal != NULL) {
        return (Expression*)literal;
      }
      if(parser->in_each && strcmp(word, "item") == 0) {
        // The element itself, a path with nothing after its owner.
        MemberExpression* member = expression_create_member(parser->arena);
        member->owner = word;
        return (Expression*)member;
      }
      IdentifierExpression* identifier = expression_create_identifier(parser->arena);
      identifier->name = word;
      return (Expression*)identifier;
    }
    case TOKEN_SYMBOL: {
      SymbolExpression* symbol = expression_create_symbol(parser->arena);
      symbol->name = word;
      return (Expression*)symbol;
    }
    case TOKEN_NOT: {
      parser_error_back(parser, parser->token_len,
        "! goes only where a value is tested or shown: in a guard, as in guard(!context.done), or in a view, as in hidden={!done}. Store the value itself, and negate it there.");
      return NULL;
    }
    default: {
      if(!parser_report_operator(parser, token, NULL)) {
        parser_error_back(parser, parser->token_len, value_help);
      }
      return NULL;
    }
  }
}

static const char* const host_hint = "Lucy names values but never computes them:";

bool parser_report_operator(Parser* parser, TokenType token, const char* before) {
  char c = parser_char(parser);
  char next = parser_peek(parser);
  size_t back = parser->token_len;
  switch(token) {
    case TOKEN_BEGIN_CALL: {
      if(before != NULL) {
        parser_error_backf(parser, back,
          "%s functions are named, not called. Write %s, and it is called with the context and the event; for more than that, name a function in the host that does it.",
          host_hint, before);
      } else {
        parser_error_backf(parser, back, "%s a function is named, not called with arguments.", host_hint);
      }
      return true;
    }
    case TOKEN_ASSIGNMENT: {
      parser_error_backf(parser, back,
        "%s there are no comparisons. Name a function in the host that compares, from use, as in guard(isEmpty).", host_hint);
      return true;
    }
    case TOKEN_NOT: {
      if(next == '=') {
        parser_error_backf(parser, back,
          "%s there are no comparisons. Name a function in the host that compares, from use, as in guard(isEmpty).", host_hint);
      } else {
        parser_error_back(parser, back, "! goes before a key or a path, as in !done or !event.data.done.");
      }
      return true;
    }
    case TOKEN_NUMBER: {
      if(parser->source[parser->word_start] == '-') {
        // count -1
        parser_error_backf(parser, back,
          "%s there is no arithmetic. Name a function in the host that computes it, from use, as in assign(count, nextCount).", host_hint);
        return true;
      }
      return false;
    }
    case TOKEN_UNKNOWN: {
      return parser_report_operator_char(parser, c, back);
    }
    default: {
      return false;
    }
  }
}

bool parser_report_operator_char(Parser* parser, char c, size_t back) {
  switch(c) {
    case '+':
    case '-':
    case '*':
    case '/':
    case '%': {
      parser_error_backf(parser, back,
        "%s there is no arithmetic. Name a function in the host that computes it, from use, as in assign(count, nextCount).", host_hint);
      return true;
    }
    case '<':
    case '>': {
      parser_error_backf(parser, back,
        "%s there are no comparisons. Name a function in the host that compares, from use, as in guard(isEmpty).", host_hint);
      return true;
    }
    case '&': {
      parser_error_backf(parser, back,
        "%s there is no &&. Guards in a row must all pass, as in => guard(a) => guard(b); for anything else, name a function in the host.", host_hint);
      return true;
    }
    case '|': {
      parser_error_backf(parser, back,
        "%s there is no ||. Name a function in the host that decides, from use, as in guard(canSave).", host_hint);
      return true;
    }
    case '?': {
      parser_error_backf(parser, back,
        "%s there is no ?: or ??. Name a function in the host that chooses, from use.", host_hint);
      return true;
    }
    case '`': {
      parser_error_backf(parser, back,
        "%s there are no template strings. Name a function in the host that builds the string, from use.", host_hint);
      return true;
    }
    case '[': {
      parser_error_backf(parser, back,
        "%s there is no indexing. A path is names, as in event.data.done; for an item of a list, name a function in the host.", host_hint);
      return true;
    }
    default: {
      return false;
    }
  }
}
