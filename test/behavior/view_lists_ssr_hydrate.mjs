// render() for hydration, with a list made from an array: the list is
// between its markers, each machine of it rendering its own.
export const target = 'ssr';
export const hydrate = true;

export const source = `
machine problem {
  input where
  input text

  initial state shown {}

  view {
    <li>{where}: {text}</li>
  }
}

machine report {
  input diagnostics

  initial state ready {
    @entry => append(problems, each(context.diagnostics, spawn(problem) {
      where = item.line
      text = item.message
    }))
    more => append(problems, each(event.data, spawn(problem) {
      where = item.line
      text = item.message
    })) => trim(problems, 2)
    fixed => clear(problems)
  }

  view {
    <p>{problems.length} problems</p>
    <ol>{problems}</ol>
  }
}
`;

export default function run({ mod, assert }) {
  const report = mod.createReport({
    context: { diagnostics: [{ line: 1, message: 'a' }, { line: 2, message: 'c' }] }
  }).start();
  assert.equal(report.render(),
    '<p><!--[-->2<!--]--> problems</p><ol><!--[-->' +
    '<li><!--[-->1<!--]-->: <!--[-->a<!--]--></li><li><!--[-->2<!--]-->: <!--[-->c<!--]--></li>' +
    '<!--]--></ol>');
  report.send('fixed');
  assert.equal(report.render(), '<p><!--[-->0<!--]--> problems</p><ol><!--[--><!--]--></ol>');
}
