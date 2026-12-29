#pragma once

/*
 * The parser's internals, shared by the files in parser/. The rest of the
 * compiler only needs parser.h.
 */

#include <stdbool.h>
#include <stddef.h>

#include "../ast/node.h"
#include "../ast/program.h"
#include "../diagnostic.h"
#include "../support/arena.h"
#include "../support/str_builder.h"
#include "../support/str_set.h"

/*
 * What each parse function returns. By the time one returns PARSE_ERROR or
 * PARSE_FATAL it has reported the error.
 */
typedef enum ParseStatus {
  PARSE_OK,
  // There was an error, but the parser can carry on and look for more.
  PARSE_ERROR,
  // There was an error the parser can't carry on from: every caller
  // returns PARSE_FATAL at once, without tidying up.
  PARSE_FATAL,
} ParseStatus;

/*
 * Record result, what a nested parse returned, in *status, which keeps the
 * worst result so far, and return result. A caller stops at once when a
 * nested parse is fatal:
 *
 *   if(parse_merge(&status, parser_consume_state(parser)) == PARSE_FATAL) {
 *     return PARSE_FATAL;
 *   }
 */
static inline ParseStatus parse_merge(ParseStatus* status, ParseStatus result) {
  if(result > *status) {
    *status = result;
  }
  return result;
}

// The keyword before a state: `initial state a` or `final state b`.
typedef enum Modifier {
  MODIFIER_NONE,
  MODIFIER_INITIAL,
  MODIFIER_FINAL,
} Modifier;

/*
 * The parser's state for one parse. It lives on parse()'s stack and is set
 * up with parser_init. Words, nodes and everything else it creates come
 * from arena, which belongs to the caller and outlives the parse, so there
 * is nothing to tear down.
 */
typedef struct Parser {
  Arena* arena;
  const char* source;
  const char* filename;
  size_t source_len;
  size_t index;
  size_t line;
  size_t column;
  bool started;

  Modifier modifier;
  size_t word_start;
  size_t word_end;
  // The current word, an arena string. parser_take_word hands it to a node.
  const char* word;
  size_t word_len;
  size_t token_len;
  // The last string read ran into the end of its line, with no closing
  // quote.
  bool string_unclosed;

  // The names of the guards and actions declared so far.
  StrSet guard_names;
  StrSet action_names;

  Program* program;
  Node* node;
  Node* parent_node;
  // How many machines enclose the parser now. See MAX_MACHINE_DEPTH.
  size_t machine_depth;
  // In the block of a spawn in each(...), where `item` is the element.
  bool in_each;

  // Where errors go. The compile's result owns it.
  DiagnosticList* diagnostics;
} Parser;

// A position for an error message. Signed, because the lexer's line count
// can briefly go below zero while it rewinds.
typedef struct Position {
  long line;
  long column;
} Position;

/* lexer.c: the cursor, words and tokens. */

typedef enum TokenType {
  TOKEN_EOF,               // the end of the source
  TOKEN_EOL,               // a newline
  TOKEN_IDENTIFIER,        // a word, keywords included
  TOKEN_ASSIGNMENT,        // =
  TOKEN_CALL,              // =>
  TOKEN_BEGIN_BLOCK,       // {
  TOKEN_END_BLOCK,         // }
  TOKEN_STRING,            // 'text' or "text"
  TOKEN_INTEGER,           // 200
  TOKEN_TIMEFRAME,         // 2s
  TOKEN_UNKNOWN,           // anything else
  TOKEN_BEGIN_CALL,        // (
  TOKEN_END_CALL,          // )
  TOKEN_COMMA,             // ,
  TOKEN_LOCAL,             // @entry
  TOKEN_SYMBOL,            // :name
  TOKEN_MEMBER_EXPRESSION, // the first word of a.b
  TOKEN_NUMBER,            // -1, 2.5: a number that isn't only digits
  TOKEN_NOT,               // !
} TokenType;

/* Whether the cursor is still inside the source. */
bool parser_in_bounds(const Parser*);
/* The character at the cursor, or NUL past the end. */
char parser_char(const Parser*);
/* The character after it, or NUL past the end. */
char parser_peek(const Parser*);
/* Move the cursor to the next character and return it. The first call
 * stays on the first character. */
char parser_next(Parser*);
/* Move the cursor back count characters, keeping line and column right. */
void parser_rewind(Parser*, size_t count);
/* The line and column of the character count characters back. */
void parser_find_position(const Parser*, Position*, size_t count);
void parser_advance_line(Parser*);
void parser_advance_column(Parser*);
/* Set the current word, an arena string from start to end in the source. */
void parser_set_word(Parser*, const char* word, size_t start, size_t end);
/* The current word, which the parser forgets. */
const char* parser_take_word(Parser*);
/* Read the next token. A word's text is then the current word. */
TokenType parser_next_token(Parser*);

/* parser.c: the parser's state, and the entry point. */

/* Set up a parser for source. Nothing needs tearing down after. */
void parser_init(Parser*, Arena*, Program*, const char* source, const char* filename, DiagnosticList*);
/*
 * Add node as the last child of the current node (or of the program at the
 * top level) and make it the current node. parser_leave_node goes back to
 * its parent.
 */
void parser_enter_node(Parser*, Node*);
void parser_leave_node(Parser*);

/* The names of the guards and actions declared so far. */
void parser_add_guard_name(Parser*, const char*);
void parser_add_action_name(Parser*, const char*);
bool parser_has_guard_name(const Parser*, const char*);
bool parser_has_action_name(const Parser*, const char*);

/* call.c: calls such as guard(x). */

/*
 * Called by parser_consume_call for each of a call's arguments: a word,
 * a number, a timeframe or a :symbol. expr is the expression the caller
 * passed, for the handler to fill in; index counts the arguments and
 * commas so far.
 */
typedef ParseStatus (*CallArgHandler)(Parser*, void* expr, TokenType, const char* arg, size_t index);

/*
 * Parse a call's argument list, `(a, b)`, after its name (fn_name, for
 * error messages), passing each argument to on_args.
 */
ParseStatus parser_consume_call(Parser*, const char* fn_name, void* expr, CallArgHandler on_args);

/*
 * Check that a call such as guard(x) got the argument it needs, arg being
 * what the argument handler stored (NULL if nothing). status is what
 * parser_consume_call returned. With no argument this reports an error,
 * unless the call already reported one, and returns PARSE_ERROR.
 */
ParseStatus parser_expect_call_argument(Parser*, const char* fn_name, const void* arg, ParseStatus status);

/*
 * error.c: report an error in the source, adding it to the parse's
 * diagnostics. The parse functions then return PARSE_ERROR or PARSE_FATAL.
 */

/* At the current position. */
void parser_error(Parser*, const char* message);
/* At the position back characters before the current one. */
void parser_error_back(Parser*, size_t back, const char* message);
/* The same, with a message formatted as by printf and cut to 255 bytes. */
void parser_error_backf(Parser*, size_t back, const char* format, ...)
  STR_BUILDER_PRINTF(3, 4);
/* "Unexpected identifier", at the current position. */
void parser_error_unexpected_identifier(Parser*);

/* keyword.c: keywords and @entry/@exit. */

typedef enum Keyword {
  KEYWORD_NONE, // not a keyword
  KEYWORD_USE,
  KEYWORD_STATE,
  KEYWORD_INITIAL,
  KEYWORD_FINAL,
  KEYWORD_ACTION,
  KEYWORD_GUARD,
  KEYWORD_ASSIGN,
  KEYWORD_INVOKE,
  KEYWORD_MACHINE,
  KEYWORD_DELAY,
  KEYWORD_ON,
  KEYWORD_SPAWN,
  KEYWORD_SEND,
  KEYWORD_EVENT,
  KEYWORD_INPUT,
  KEYWORD_APPEND,
  KEYWORD_REMOVE,
  KEYWORD_CLEAR,
  KEYWORD_TRIM,
  KEYWORD_STOP,
  KEYWORD_VIEW,
} Keyword;

/* The keyword a word is where an action goes: as keyword_lookup, but stop
   only when a ( follows it. The word was just read. */
Keyword parser_action_keyword(const Parser*, const char* word);
/* The keyword a word is, or KEYWORD_NONE (also for NULL). */
Keyword keyword_lookup(const char*);

/* LOCAL_ENTRY or LOCAL_EXIT for "@entry" or "@exit", otherwise LOCAL_NONE. */
LocalKind local_lookup(const char*);
const char* local_name(LocalKind);

/* timeframe.c: delays such as 200 or 2s. */

typedef struct Timeframe {
  // In milliseconds.
  int time;
  // Why the timeframe isn't valid, or NULL if it is.
  const char* error;
} Timeframe;

bool timeframe_is_digit(char);
/* Whether c can be part of a timeframe: a digit, or the s or m suffix. */
bool timeframe_is_char(char);
/* Parse the len characters of word as a timeframe. */
Timeframe timeframe_parse(const char* word, size_t len);

/* The parsers for each construct, one file each. */

ParseStatus parser_consume_machine(Parser*);
ParseStatus parser_consume_implicit_machine(Parser*, TokenType);
ParseStatus parser_consume_state(Parser*);
ParseStatus parser_consume_use(Parser*);
ParseStatus parser_consume_event(Parser*);
ParseStatus parser_consume_local(Parser*, LocalKind);
ParseStatus parser_consume_transition(Parser*);
ParseStatus parser_consume_invoke(Parser*);
ParseStatus parser_consume_action(Parser*);
ParseStatus parser_consume_inline_action(Parser*, Node*);
ParseStatus parser_consume_guard(Parser*);
ParseStatus parser_consume_inline_guard(Parser*, TransitionNode*);
ParseStatus parser_consume_inline_assign_args(Parser*, void*, TokenType, const char*, size_t);
ParseStatus parser_consume_inline_assign(Parser*, Node*);
/* append(key, spawn(x)), after the word append. */
ParseStatus parser_consume_inline_append(Parser*, Node*);
/* The call of an append, into expression, which becomes one. */
ParseStatus parser_consume_append_call(Parser*, AssignExpression* expression);
/* remove(key, value), after the word remove. */
ParseStatus parser_consume_inline_remove(Parser*, Node*);
ParseStatus parser_consume_remove_call(Parser*, RemoveExpression* expression);
/* clear(key), trim(key, count) or stop(key), after the word, which keyword is. */
ParseStatus parser_consume_inline_clear(Parser*, Node*, Keyword keyword);
ParseStatus parser_consume_clear_call(Parser*, ClearExpression* expression, Keyword keyword);
ParseStatus parser_consume_inline_send_args(Parser*, void*, TokenType, const char*, size_t);
ParseStatus parser_consume_inline_send(Parser*, Node*);
ParseStatus parser_consume_inline_spawn(Parser*, AssignExpression*);
/*
 * One line of a spawn's block, or of an invoke's, after its name: the =
 * (unless it was read already) and the value, which is added to the
 * spawn's fields. symbol says the line is `:name = function`.
 */
ParseStatus parser_consume_spawn_field(Parser*, SpawnExpression*, bool symbol, const char* name, bool after_equals);
/* Report what follows a line of a spawn's block, token, which isn't the
 * end of the line. */
void parser_error_after_field(Parser*, const SpawnExpression*, TokenType token);
ParseStatus parser_consume_input(Parser*);
/* view.c: `view { ... }` in a machine, after the word view. */
ParseStatus parser_consume_view(Parser*);
/* `view(name) { ... }` in a state, after the word view. */
ParseStatus parser_consume_part(Parser*);
/*
 * value.c. A value, token being its first token and word that token's
 * text (NULL for a !). NULL, after an error, when it isn't one.
 */
Expression* parser_consume_value(Parser*, TokenType token, const char* word);
/* A literal: a string, a number, true, false or null. NULL when token and
 * word aren't one, after an error if they were a bad one. */
LiteralExpression* parser_consume_literal(Parser*, TokenType token, const char* word);
/* A path, after its first word, owner, which has to be event or context:
 * the rest of it, .data or .key and any names after. NULL after an error. */
Expression* parser_consume_path(Parser*, const char* owner);
/*
 * If token, just read after a value (before, for a word, or NULL), is an
 * operator, a call or anything else that computes, report an error that
 * says so, and return true.
 */
bool parser_report_operator(Parser*, TokenType token, const char* before);
/* The same for a character, c, of an operator, which starts back
 * characters before the current one. */
bool parser_report_operator_char(Parser*, char c, size_t back);
/* The literal true, false or null that word is, or NULL. */
LiteralExpression* parser_keyword_literal(Parser*, const char* word);
/* A string's value, from the word with its quotes: its escapes undone.
 * NULL, after an error back characters before the cursor, for an escape
 * it doesn't have. */
const char* parser_string_value(Parser*, const char* word, size_t back);
/* Whether a number is written as JavaScript can read it: no leading 0. */
bool parser_number_is_valid(const char* word);
/* What a value can be, for an error. */
const char* parser_value_help(void);
ParseStatus parser_consume_inline_delay(Parser*, TransitionNode*);
/*
 * is.c. Whether word, just read, is the word is with a ( right after it,
 * which starts is(state) or is(key, state).
 */
bool parser_at_is(const Parser*, const char* word);
/* is(state) or is(key, state), after the word is, the ( being next: read
 * up to and including its ). NULL after an error. */
IsExpression* parser_consume_is(Parser*);
