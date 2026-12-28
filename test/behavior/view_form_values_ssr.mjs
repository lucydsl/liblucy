// On a server, value={key} on a textarea is its text, since a textarea
// reads no value attribute, and on a select it marks the option with that
// value selected: by its value attribute, or else its text (home#22).
// Options that a list's machines render are told the select's value, to
// mark their own.
export const target = 'ssr';

export const source = `
machine choice {
  input value
  initial state shown {}
  view {
    <option value={value}>{value}</option>
  }
}

machine picker {
  input picked
  initial state ready {
    @entry => append(choices, spawn(choice) { value = 'a' }) => append(choices, spawn(choice) { value = 'b' })
  }
  view {
    <select value={picked}><option value="">None</option>{choices}</select>
  }
}

machine note {
  input text
  input size
  input custom = 'xl'

  initial state editing {
    input => assign(text, event.data)
    pick => assign(size, event.data)
  }

  view {
    <textarea value={text} on:input={input}></textarea>
    <select value={size} on:change={pick}>
      <option value="s">Small</option>
      <option value="m" selected>Medium</option>
      <option>
        Extra   large
      </option>
      <option value={custom}>Custom</option>
    </select>
  }
}
`;

export default function run({ mod, assert }) {
  const note = mod.createNote({ context: { text: 'a <b> & "c"', size: 's' } }).start();
  assert.equal(note.render(),
    '<textarea>\na &#60;b&#62; &#38; &#34;c&#34;</textarea>' +
    '<select><option value="s" selected>Small</option><option value="m">Medium</option>' +
    '<option>Extra   large</option><option value="xl">Custom</option></select>',
    'the text in the textarea, the option with the value selected, and no other');

  note.send({ type: 'pick', data: 'Extra large' });
  note.send({ type: 'input', data: '\nstarts with a line break' });
  const html = note.render();
  assert.ok(html.startsWith('<textarea>\n\nstarts with a line break</textarea>'),
    "a line break after the tag, which HTML drops, keeps the value's own");
  assert.ok(html.includes('<option selected>Extra   large</option>'), "an option without a value is chosen by its text, spaces collapsed");
  assert.ok(html.includes('<option value="m">Medium</option>'), 'a selected written in the markup gives way to the value');

  note.send({ type: 'pick', data: 'xl' });
  assert.ok(note.render().includes('<option value="xl" selected>Custom</option>'), 'an option whose value is bound');

  note.send({ type: 'input', data: null });
  note.send({ type: 'pick', data: null });
  assert.ok(note.render().startsWith('<textarea>\n</textarea><select><option value="s">Small</option>'),
    'null shows nothing, and selects nothing');

  const picker = mod.createPicker({ context: { picked: 'b' } }).start();
  assert.equal(picker.render(), '<select><option value="">None</option><option value="a">a</option><option value="b" selected>b</option></select>',
    "a list's machine marks its own option");
  assert.equal(picker.context.choices[1].render(), '<option value="b">b</option>', 'and on its own, nothing');
}
