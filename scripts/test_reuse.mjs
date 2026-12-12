#!/usr/bin/env node
// Compiles every snapshot twice in one module instance. Each snapshot test
// runs in a fresh process, so this is what catches state that leaks or is
// freed wrongly between compiles. Between the two rounds it compiles inputs
// that used to break the instance for every compile after them.
import { readdirSync, readFileSync, existsSync } from 'fs';
import { createCompiler } from '../liblucy.mjs';

// The module has to work with no imports at all, which a libc function
// that calls into WASI would break.
const wasmModule = new WebAssembly.Module(readFileSync('dist/lucy.wasm'));
const imports = WebAssembly.Module.imports(wasmModule);
if(imports.length) {
  console.log(`FAILED - dist/lucy.wasm imports ${imports.map(i => `${i.module}.${i.name}`).join(', ')}`);
  process.exit(1);
}
const instance = new WebAssembly.Instance(wasmModule, {});

// Failing compiles print their errors. Keep the expected ones out of the
// test output.
let quiet = false;
// What compile prints with console.log: its warnings.
const printed = [];
const compile = createCompiler(instance, {
  print(message) {
    printed.push(message);
    if(!quiet) console.log(message);
  },
  printErr(message) {
    if(!quiet) console.error(message);
  }
});

const dir = 'test/snapshots';
const names = readdirSync(dir).filter(name => !existsSync(`${dir}/${name}/.skip`));
const tests = names.filter(name => !name.startsWith('error_'));
const errorTests = names.filter(name => name.startsWith('error_'));
let failed = 0;

function fail(message) {
  console.log(`FAILED - ${message}`);
  failed++;
}

function compileSnapshots(round) {
  for(const name of tests) {
    const filename = `${dir}/${name}/input.lucy`;
    const dts = name.startsWith('dts_');
    const ts = name.startsWith('ts_');
    const expectedFile = `${dir}/${name}/expected.${dts ? 'd.ts' : ts ? 'ts' : 'js'}`;
    const expected = readFileSync(expectedFile, 'utf-8');
    let actual;
    try {
      const result = compile(readFileSync(filename, 'utf-8'), filename, { format: ts ? 'ts' : 'js', target: name.includes('ssr_') ? 'ssr' : 'dom', hydrate: name.includes('hydrate_') });
      actual = dts ? result.dts : ts ? result.ts : result.js;
    } catch(err) {
      actual = String(err);
    }
    if(actual !== expected) {
      fail(`(round ${round}) ${filename}`);
    }
  }
}

compileSnapshots(1);

// The source used to be copied onto the 64 KB stack, which this
// overflowed, and the heap was a fixed 16 MB, which this outgrew.
const longName = 'a'.repeat(5000000);
try {
  const result = compile(`state ${longName} {\n  go => ${longName}\n}\n`, 'long.lucy');
  if(!result.js.includes(`\n    ${longName}: {\n`)) {
    fail('long identifier: wrong output');
  }
} catch(err) {
  fail(`long identifier: ${err}`);
}

// The parser recursed without limit, and about 150 nested machines
// overflowed the stack in the debug build. 64 levels compile, even with an
// error reported from the deepest; more are an error.
function nest(depth, inner = '') {
  return 'machine m {\n  state a {\n'.repeat(depth) + inner + '}\n}\n'.repeat(depth);
}
quiet = true;
for(const [depth, inner, ok] of [[64, '', true], [64, '  bogus\n', false], [65, '', false], [5000, '', false]]) {
  try {
    compile(nest(depth, inner), 'nested.lucy');
    if(!ok) fail(`${depth} nested machines compiled`);
  } catch(err) {
    if(ok || err.message !== 'Compiler error') {
      fail(`${depth} nested machines: ${err}`);
    }
  }
}

// Failed compiles used to leak their result. The error they throw carries
// the diagnostics, whose text is what lucyc prints before its own
// "Compilation failed!".
for(let i = 0; i < 50; i++) {
  for(const name of errorTests) {
    const filename = `${dir}/${name}/input.lucy`;
    try {
      compile(readFileSync(filename, 'utf-8'), filename);
      fail(`${filename} compiled`);
    } catch(err) {
      if(err.message !== 'Compiler error') {
        fail(`${filename}: ${err}`);
        continue;
      }
      const expected = readFileSync(`${dir}/${name}/expected.error`, 'utf-8');
      const text = err.diagnostics.map(d => d.text).join('') + 'Compilation failed!\n';
      if(text !== expected || !err.diagnostics.every(d => d.severity === 'error' && d.line > 0)) {
        fail(`${filename}: diagnostics don't match expected.error`);
      }
    }
  }
}
quiet = false;

// A compile that succeeds returns its warnings, each at its place where it
// has one; print: false keeps them off the console.
{
  const source = readFileSync(`${dir}/../unit/event-warnings/input.lucy`, 'utf-8');
  quiet = true;
  printed.length = 0;
  compile(source, 'events.lucy');
  if(printed.length !== 7) {
    fail(`printed ${printed.length} warnings, not 7`);
  }
  printed.length = 0;
  const result = compile(source, 'events.lucy', { print: false });
  quiet = false;
  if(printed.length > 0) {
    fail(`print: false printed ${printed.length} lines`);
  }
  const first = result.warnings[0];
  if(result.warnings.length !== 7 || !result.warnings.every(d => d.severity === 'warning' && d.line > 0) ||
     first.line !== 5 || first.column !== 16 || !first.message.startsWith('Event [pong] in state [only]') ||
     first.text !== `events.lucy:5:16: ${first.message}\n`) {
    fail(`warnings: ${JSON.stringify(result.warnings.slice(0, 2))}`);
  }
  if(compile('state a {}\n', 'none.lucy').warnings.length !== 0) {
    fail('a compile without warnings returned some');
  }
}

compileSnapshots(2);

process.exit(failed ? 1 : 0);
