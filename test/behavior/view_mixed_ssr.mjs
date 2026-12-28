// Mixed attributes on a server: the text as written, escaped, with each
// key or path in it escaped and shown as text is (nothing for null and
// undefined), whatever quotes the source used. Literals are folded in.
export const target = 'ssr';

export const source = `
machine card {
  input status = 'idle'

  initial state shown {
    focus => assign(focus, 'card--focused') => shown
    blur => assign(focus, null) => shown
    rename => assign(user, event.data) => shown
    flag => assign(focus, false) => shown
  }

  view {
    <div class="card card--{status} {focus}" data-note='say "hi" &amp; {user.name}' title="{'{'}x{'}'}">
      <a href="/u/{user.id}?tab={status}&page=2">{user.name}</a>
      <input value="{status}!">
    </div>
  }
}
`;

export default function run({ mod, assert }) {
  const card = mod.createCard().start();
  const tail = '</a><input value="idle!"></div>';
  assert.equal(card.render(),
    '<div class="card card--idle " data-note="say &#34;hi&#34; &#38; " title="{x}">' +
    '<a href="/u/?tab=idle&#38;page=2">' + tail);

  card.send('focus');
  card.send({ type: 'rename', data: { id: 7, name: '<Ada & "Bo">' } });
  assert.equal(card.render(),
    '<div class="card card--idle card--focused" data-note="say &#34;hi&#34; &#38; &#60;Ada &#38; &#34;Bo&#34;&#62;" title="{x}">' +
    '<a href="/u/7?tab=idle&#38;page=2">&#60;Ada &#38; &#34;Bo&#34;&#62;' + tail);

  // null shows nothing; false shows as the word, as text does.
  card.send('blur');
  assert.match(card.render(), /^<div class="card card--idle " /);
  card.send('flag');
  assert.match(card.render(), /^<div class="card card--idle false" /);

  // An input with a default is the starting value.
  const other = mod.createCard({ context: { status: 'busy' } }).start();
  assert.match(other.render(), /^<div class="card card--busy " /);
}
