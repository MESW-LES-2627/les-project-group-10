import { appendFileSync, readFileSync } from 'node:fs';

if (process.argv[2] === 'collect') {
  const { numPassedTests: passed } = JSON.parse(readFileSync('coverage/tests.json', 'utf8'));
  const {
    total: {
      lines: { covered, total: lines },
    },
  } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));

  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `metrics=${JSON.stringify({ passed, covered, lines })}\n`,
  );
} else {
  const frontend = JSON.parse(process.env.FRONTEND_METRICS);
  const backend = JSON.parse(process.env.BACKEND_METRICS);
  const total = {
    passed: frontend.passed + backend.passed,
    covered: frontend.covered + backend.covered,
    lines: frontend.lines + backend.lines,
  };
  const rows = [
    ['Frontend', frontend],
    ['Backend', backend],
    ['**Total**', total],
  ].map(([label, { passed, covered, lines }]) => {
    const coverage = lines > 0 ? `${((covered / lines) * 100).toFixed(2)}%` : 'N/A';
    return `| ${label} | ${passed} | ${coverage} |`;
  });
  const summary = [
    '## Vitest test coverage',
    '',
    '| Suite | Tests passed | Line coverage |',
    '| --- | ---: | ---: |',
    ...rows,
    '',
    'Backend includes unit and database integration tests. Total coverage uses covered lines divided by measurable lines across both packages.',
    '',
  ].join('\n');

  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
}
