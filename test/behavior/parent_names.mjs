// An import called parent is renamed in the output, and the machine's
// parent keeps its name, as the variable and as the option.
export const source = `
use './util.js' { parent }

machine kid {
  initial state idle {
    go => action(parent) => send(parent, went) => idle
  }
}
`;

export const modules = {
  './util.js': `
import { log } from './log.js';
export const parent = () => { log.push('the import'); };
`
};

export default function run({ mod, log, assert }) {
  const got = [];
  const kid = mod.createKid({ parent: { send: event => got.push(event.type) } }).start();
  kid.send('go');
  assert.deepEqual(log.splice(0), ['the import']);
  assert.deepEqual(got, ['went']);
}
