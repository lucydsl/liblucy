// The ssr target with a list made from an array: what each makes as the
// machine starts is in render()'s HTML, and the HTML follows clear, trim
// and each later, as render() reads the list when it's called.
export const target = 'ssr';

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
    context: { diagnostics: [{ line: 1, message: 'a <b>' }, { line: 2, message: 'c' }] }
  }).start();
  assert.equal(report.render(), '<p>2 problems</p><ol><li>1: a &#60;b&#62;</li><li>2: c</li></ol>');
  report.send({ type: 'more', data: [{ line: 3, message: 'd' }] });
  assert.equal(report.render(), '<p>2 problems</p><ol><li>2: c</li><li>3: d</li></ol>');
  report.send('fixed');
  assert.equal(report.render(), '<p>0 problems</p><ol></ol>');
  report.stop();

  // No array: an empty list.
  const empty = mod.createReport().start();
  assert.equal(empty.render(), '<p>0 problems</p><ol></ol>');
}
