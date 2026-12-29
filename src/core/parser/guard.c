#include "internal.h"

#include <stdbool.h>
#include <string.h>

/*
 * guard(x): a function from use, a :symbol, or the name of a guard, which
 * is called with the context and the event; or a key or a path, whose
 * value is tested: guard(done) is guard(context.done), as no function has
 * that name, and guard(event.data.ok) reads the event; or a state, tested
 * with is: guard(is(running)), guard(is(tabs, js)). `!` negates a key, a
 * path or is: guard(!done). It never negates a function, which would be
 * computing: the host names the opposite instead.
 */

static const char* const guard_help =
  "A guard is a function from use, a :symbol, a guard's name, a key, a path, as in guard(event.data.done), or a state, as in guard(is(running)). ! negates a key, a path or is, as in guard(!done).";

// Whether name is a function the source has named so far: imported with
// use, or a named guard or action.
static bool names_function(const Parser* parser, const char* name) {
  if(parser_has_guard_name(parser, name) || parser_has_action_name(parser, name)) {
    return true;
  }
  for(const Node* node = parser->program->body; node != NULL; node = node->next) {
    if(node->type != NODE_IMPORT) {
      continue;
    }
    for(const Node* child = node->child; child != NULL; child = child->next) {
      if(strcmp(((const ImportSpecifierNode*)child)->imported, name) == 0) {
        return true;
      }
    }
  }
  return false;
}

// The path context.name, for a key named alone.
static Expression* context_key(Parser* parser, const char* name) {
  MemberExpression* member = expression_create_member(parser->arena);
  member->owner = "context";
  IdentifierExpression* property = expression_create_identifier(parser->arena);
  property->name = name;
  member->property = (Expression*)property;
  return (Expression*)member;
}

// What ! negates, after the !: a key of the context, a path or is(...).
static Expression* consume_negated(Parser* parser) {
  TokenType token = parser_next_token(parser);
  if(token == TOKEN_MEMBER_EXPRESSION) {
    return parser_consume_path(parser, parser_take_word(parser));
  }
  if(token == TOKEN_IDENTIFIER) {
    const char* name = parser_take_word(parser);
    if(parser_at_is(parser, name)) {
      return (Expression*)parser_consume_is(parser);
    }
    if(names_function(parser, name)) {
      parser_error_backf(parser, parser->word_len,
        "! goes on a key or a path, and %s is a function. Lucy names values but never computes them: name the opposite in the host, as a guard of its own.", name);
      return NULL;
    }
    // A key: guard(!done) is guard(!context.done).
    return context_key(parser, name);
  }
  if(token == TOKEN_SYMBOL) {
    parser_error_back(parser, parser->token_len,
      "! goes on a key or a path, and a :symbol is a function. Lucy names values but never computes them: name the opposite, as a guard of its own.");
    return NULL;
  }
  parser_error_back(parser, parser->token_len, "! goes on a key, a path or is, as in guard(!done), guard(!event.data.done) or guard(!is(running)).");
  return NULL;
}

static ParseStatus consume_inline_guard_args(Parser* parser, void* expr, TokenType token, const char* arg, size_t index) {
  GuardExpression* guard_expression = (GuardExpression*)expr;

  if(index > 0) {
    if(!parser_report_operator(parser, token, NULL)) {
      parser_error_back(parser, parser->token_len, "guard takes one guard. For two, put them in a row: => guard(a) => guard(b).");
    }
    return PARSE_FATAL;
  }

  if(token == TOKEN_IDENTIFIER && parser_at_is(parser, arg)) {
    // is(state) or is(key, state), read up to its ).
    guard_expression->ref = (Expression*)parser_consume_is(parser);
    return guard_expression->ref == NULL ? PARSE_FATAL : PARSE_OK;
  }
  if(token == TOKEN_IDENTIFIER && parser_consume_literal(parser, token, arg) != NULL) {
    parser_error_back(parser, parser->token_len, guard_help);
    return PARSE_FATAL;
  }
  if(token == TOKEN_IDENTIFIER && names_function(parser, arg)) {
    IdentifierExpression* ref = expression_create_identifier(parser->arena);
    ref->name = arg;
    guard_expression->ref = (Expression*)ref;
  } else if(token == TOKEN_IDENTIFIER) {
    // Not a function the source names, so a key: guard(done) is
    // guard(context.done).
    guard_expression->ref = context_key(parser, arg);
  } else if(token == TOKEN_SYMBOL) {
    SymbolExpression* ref = expression_create_symbol(parser->arena);
    ref->name = arg;
    guard_expression->ref = (Expression*)ref;
  } else if(token == TOKEN_MEMBER_EXPRESSION) {
    guard_expression->ref = parser_consume_path(parser, arg);
    if(guard_expression->ref == NULL) {
      return PARSE_FATAL;
    }
  } else if(token == TOKEN_NOT) {
    Expression* negated = consume_negated(parser);
    if(negated == NULL) {
      return PARSE_FATAL;
    }
    NotExpression* not_expression = expression_create_not(parser->arena);
    not_expression->ref = negated;
    guard_expression->ref = (Expression*)not_expression;
  } else {
    if(!parser_report_operator(parser, token, NULL)) {
      parser_error_back(parser, parser->token_len, guard_help);
    }
    return PARSE_FATAL;
  }

  return PARSE_OK;
}

ParseStatus parser_consume_inline_guard(Parser* parser, TransitionNode* transition_node) {
  ParseStatus status = PARSE_OK;
  GuardExpression* guard_expression = expression_create_guard(parser->arena);

  if(parse_merge(&status, parser_consume_call(parser, "guard", guard_expression, &consume_inline_guard_args)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(parse_merge(&status, parser_expect_call_argument(parser, "guard", guard_expression->ref, status)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(guard_expression->ref == NULL) {
    return status;
  }

  TransitionGuard* guard = node_transition_add_guard(parser->arena, transition_node, NULL);
  guard->expression = guard_expression;

  return status;
}

/* Public API */
ParseStatus parser_consume_guard(Parser* parser) {
  AssignmentNode* assignment = node_create_assignment(parser->arena, ASSIGNMENT_GUARD);
  Node* node = (Node*)assignment;
  parser_enter_node(parser, node);

  TokenType token;

  token = parser_next_token(parser);

  if(token != TOKEN_IDENTIFIER) {
    parser_error_unexpected_identifier(parser);
    return PARSE_FATAL;
  }

  assignment->binding_name = parser_take_word(parser);

  token = parser_next_token(parser);

  if(token != TOKEN_ASSIGNMENT) {
    parser_error(parser, "Expected an identifier");
    return PARSE_FATAL;
  }

  token = parser_next_token(parser);
  switch(token) {
    case TOKEN_IDENTIFIER: {
      IdentifierExpression* expression = expression_create_identifier(parser->arena);
      expression->name = parser_take_word(parser);
      assignment->value = (Expression*)expression;
      break;
    }
    case TOKEN_SYMBOL: {
      SymbolExpression* expression = expression_create_symbol(parser->arena);
      expression->name = parser_take_word(parser);
      assignment->value = (Expression*)expression;
      break;
    }
    default: {
      parser_error_back(parser, parser->token_len, "Expected an identifier");
      return PARSE_FATAL;
    }
  }

  parser_add_guard_name(parser, assignment->binding_name);
  parser_leave_node(parser);
  return PARSE_OK;
}
