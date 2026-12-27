#include "printer.h"

#include <ctype.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

// The line and column of offset in the source, both counting from 0.
static void position_of(Printer* printer, size_t offset, long* line_out, long* column_out) {
  long line = 0;
  long column = 0;
  for(size_t i = 0; i < offset && printer->source[i] != '\0'; i++) {
    if(printer->source[i] == '\n') {
      line++;
      column = 0;
    } else {
      column++;
    }
  }
  *line_out = line;
  *column_out = column;
}

void printer_error_at(Printer* printer, size_t offset, const char* message) {
  long line;
  long column;
  position_of(printer, offset, &line, &column);
  diagnostic_list_add_error(printer->diagnostics, printer->filename, printer->source, strlen(printer->source), line,
    column, message);
  printer->failed = true;
}

// A warning at offset, formatted.
static void warn_at(Printer* printer, size_t offset, const char* format, va_list args) STR_BUILDER_PRINTF(3, 0);
static void warn_at(Printer* printer, size_t offset, const char* format, va_list args) {
  va_list args_copy;
  va_copy(args_copy, args);
  int len = vsnprintf(NULL, 0, format, args_copy);
  va_end(args_copy);
  size_t size = len > 0 ? (size_t)len + 1 : 1;
  char* message = arena_alloc(printer->arena, size);
  message[0] = '\0';
  if(len > 0) {
    vsnprintf(message, size, format, args);
  }
  long line;
  long column;
  position_of(printer, offset, &line, &column);
  diagnostic_list_add_warning_at(printer->diagnostics, LUCY_STREAM_STDOUT, printer->filename, line, column, message);
}

void printer_warn_at(Printer* printer, size_t offset, const char* format, ...) {
  va_list args;
  va_start(args, format);
  warn_at(printer, offset, format, args);
  va_end(args);
}

void printer_warn_state(Printer* printer, const JSState* state, const char* format, ...) {
  va_list args;
  va_start(args, format);
  warn_at(printer, state->node->name.start, format, args);
  va_end(args);
}

void printer_warn_machine(Printer* printer, const JSMachine* machine, const char* format, ...) {
  va_list args;
  va_start(args, format);
  if(machine->node->has_name) {
    warn_at(printer, machine->node->name.start, format, args);
  } else {
    // The file's unnamed machine has no name to point at.
    va_list args_copy;
    va_copy(args_copy, args);
    int len = vsnprintf(NULL, 0, format, args_copy);
    va_end(args_copy);
    size_t size = len > 0 ? (size_t)len + 1 : 1;
    char* text = arena_alloc(printer->arena, size);
    text[0] = '\0';
    if(len > 0) {
      vsnprintf(text, size, format, args);
    }
    printer_warn(printer, LUCY_STREAM_STDOUT, text);
  }
  va_end(args);
}

void printer_warn(Printer* printer, LucyStream stream, const char* text) {
  diagnostic_list_add_warning(printer->diagnostics, stream, text);
}

void printer_warnf(Printer* printer, LucyStream stream, const char* format, ...) {
  va_list args;
  va_start(args, format);
  va_list args_copy;
  va_copy(args_copy, args);
  int len = vsnprintf(NULL, 0, format, args_copy);
  va_end(args_copy);
  // len is negative only for an encoding error; print nothing then.
  size_t size = len > 0 ? (size_t)len + 1 : 1;
  char* text = arena_alloc(printer->arena, size);
  if(len > 0) {
    vsnprintf(text, size, format, args);
  }
  va_end(args);
  printer_warn(printer, stream, text);
}

const char* printer_span(Printer* printer, SourceSpan span) {
  return arena_strndup(printer->arena, printer->source + span.start, span.end - span.start);
}

const char* printer_capitalize(Printer* printer, const char* name) {
  char* copy = arena_strdup(printer->arena, name);
  copy[0] = (char)toupper((unsigned char)copy[0]);
  return copy;
}

const char* printer_any(const Printer* printer) {
  return printer->ts ? ": any" : "";
}

const char* printer_event_param(const Printer* printer, bool has_event) {
  if(!has_event) {
    return "";
  }
  return printer->ts ? "event: any" : "event";
}

const char* printer_concat(Printer* printer, const char* a, const char* b) {
  size_t a_len = strlen(a);
  size_t b_len = strlen(b);
  char* out = arena_alloc(printer->arena, a_len + b_len + 1);
  memcpy(out, a, a_len);
  memcpy(out + a_len, b, b_len + 1);
  return out;
}
