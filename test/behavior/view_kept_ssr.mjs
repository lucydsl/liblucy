// {key} on the ssr target, where the key keeps a machine: render() writes
// the machine's own render() in place, and nothing for a key holding
// nothing. A part shows one while its state is active.
export const target = 'ssr';

export const source = `
machine runner {
  input label

  initial state running {
    finish => finished
  }

  state finished {
    view(done) {
      <em>done</em>
    }
  }

  view {
    <p class="runner">{label}{part(done)}</p>
  }
}

machine console {
  initial state idle {
    @entry => assign(link, spawn(runner) { label = 'first' })
    run => assign(link, spawn(runner) { label = event.data })
    exit => stop(link)
    open => open
  }

  state open {
    @entry => assign(panel, spawn(runner) { label = 'panel' })
    close => idle
    view(drawer) {
      <aside>{panel}</aside>
    }
  }

  view {
    <section><h2>Console</h2>{link}</section>
    {part(drawer)}
  }
}
`;

export default function run({ mod, assert }) {
  const console = mod.createConsole().start();
  // Spawned as it starts, so in the HTML.
  assert.equal(console.render(), '<section><h2>Console</h2><p class="runner">first</p></section>');
  // The child renders its own state.
  console.context.link.send('finish');
  assert.equal(console.render(), '<section><h2>Console</h2><p class="runner">first<em>done</em></p></section>');
  console.send({ type: 'run', data: 'second' });
  assert.equal(console.render(), '<section><h2>Console</h2><p class="runner">second</p></section>');
  console.send('exit');
  assert.equal(console.render(), '<section><h2>Console</h2></section>');
  console.send('open');
  assert.equal(console.render(), '<section><h2>Console</h2></section><aside><p class="runner">panel</p></aside>');
  // Back in idle, whose entry spawns another.
  console.send('close');
  assert.equal(console.render(), '<section><h2>Console</h2><p class="runner">first</p></section>');
}
