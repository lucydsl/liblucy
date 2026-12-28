#include "internal.h"

#include <string.h>

/*
 * clear(key): the key of a list of machines (one that append adds to),
 * every machine of which is stopped and taken out.
 *
 * trim(key, count): the same list, of which only the last count machines,
 * the newest, are kept. The count is a whole number above 0, a literal:
 * a value named, not computed.
 *
 * stop(key): the key of one machine (one that a spawn is assigned to),
 * which is stopped, and the key set to null.
 */

static const char* const clear_help = "clear takes the key of a list, as in clear(todos).";

static const char* const stop_help = "stop takes the key that holds a machine, as in stop(link).";

static const char* const trim_help =
  "trim takes the key of a list and how many of its machines to keep, the newest, as a whole number, as in trim(log, 100).";

typedef struct ClearCall {
  ClearExpression* expression;
  Keyword keyword;
} ClearCall;

static ParseStatus consume_clear_args(Parser* parser, void* expr, TokenType token, const char* arg, size_t index) {
  ClearCall* call = (ClearCall*)expr;
  ClearExpression* clear = call->expression;
  bool trim = call->keyword == KEYWORD_TRIM;
  bool stop = call->keyword == KEYWORD_STOP;
  const char* help = trim ? trim_help : stop ? stop_help : clear_help;

  // index counts the commas too.
  if(stop && index == 0 && token == TOKEN_MEMBER_EXPRESSION) {
    // stop(context.link): context.key is how a value is named elsewhere,
    // but stop takes the key itself, as send does.
    size_t start = parser->index - parser->word_len;
    MemberExpression* path = (MemberExpression*)parser_consume_path(parser, arg);
    if(path == NULL) {
      return PARSE_FATAL;
    }
    size_t back = parser->index - start;
    const char* key = ((IdentifierExpression*)path->property)->name;
    if(strcmp(path->owner, "context") == 0 && path->rest == NULL) {
      parser_error_backf(parser, back, "stop takes the key that holds the machine: stop(%s), not stop(context.%s).", key, key);
    } else {
      parser_error_back(parser, back,
        "stop takes the key that holds a machine this one spawned, as in stop(link). A machine named by a path isn't this one's to stop.");
    }
    return PARSE_FATAL;
  }
  if(stop && index == 0 && token == TOKEN_IDENTIFIER && (strcmp(arg, "self") == 0 || strcmp(arg, "parent") == 0)) {
    if(strcmp(arg, "self") == 0) {
      parser_error_back(parser, parser->token_len,
        "stop takes the key of a machine this one spawned. A machine stops itself by going to a final state.");
    } else {
      parser_error_back(parser, parser->token_len, "stop takes the key of a machine this one spawned, not its parent, which owns it.");
    }
    return PARSE_FATAL;
  }
  if(index == 0 && token == TOKEN_IDENTIFIER) {
    clear->key = arg;
    clear->key_start = parser->word_start;
    return PARSE_OK;
  }
  if(trim && index == 2 && token == TOKEN_INTEGER) {
    if(!parser_number_is_valid(arg)) {
      parser_error_back(parser, parser->token_len, "A number has no leading zeros: write 7, not 07.");
      return PARSE_FATAL;
    }
    if(strcmp(arg, "0") == 0) {
      parser_error_backf(parser, parser->token_len, "trim keeps at least one machine. To keep none, clear the list: clear(%s).",
        clear->key != NULL ? clear->key : "key");
      return PARSE_FATAL;
    }
    clear->keep = arg;
    return PARSE_OK;
  }
  if(trim && index == 2 && (token == TOKEN_MEMBER_EXPRESSION || token == TOKEN_IDENTIFIER || token == TOKEN_SYMBOL)) {
    parser_error_back(parser, parser->token_len,
      "trim keeps a number of machines written in the source, as in trim(log, 100). It can't be a path or a function.");
    return PARSE_FATAL;
  }
  if(!parser_report_operator(parser, token, NULL)) {
    parser_error_back(parser, parser->token_len, help);
  }
  return PARSE_FATAL;
}

ParseStatus parser_consume_clear_call(Parser* parser, ClearExpression* expression, Keyword keyword) {
  ParseStatus status = PARSE_OK;
  bool trim = keyword == KEYWORD_TRIM;
  bool stop = keyword == KEYWORD_STOP;
  const char* name = trim ? "trim" : stop ? "stop" : "clear";
  expression->stop = stop;
  ClearCall call = { .expression = expression, .keyword = keyword };
  if(parse_merge(&status, parser_consume_call(parser, name, &call, &consume_clear_args)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }
  if(status == PARSE_OK && (expression->key == NULL || (trim && expression->keep == NULL))) {
    parser_error_back(parser, parser->token_len, trim ? trim_help : stop ? stop_help : clear_help);
    return PARSE_FATAL;
  }
  return status;
}

ParseStatus parser_consume_inline_clear(Parser* parser, Node* node, Keyword keyword) {
  ParseStatus status = PARSE_OK;

  ClearExpression* clear = expression_create_clear(parser->arena);
  if(parse_merge(&status, parser_consume_clear_call(parser, clear, keyword)) == PARSE_FATAL) {
    return PARSE_FATAL;
  }

  switch(node->type) {
    case NODE_TRANSITION: {
      TransitionAction* action = node_transition_add_action(parser->arena, (TransitionNode*)node, NULL);
      action->expression = (Expression*)clear;
      break;
    }
    case NODE_LOCAL: {
      TransitionAction* action = node_create_transition_action(parser->arena);
      action->expression = (Expression*)clear;
      node_local_add_action((LocalNode*)node, action);
      break;
    }
    default: {
      break;
    }
  }

  return status;
}
