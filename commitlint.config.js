export default {
  extends: ['@commitlint/config-conventional'],
  // Dependabot bodies carry long release-note lines that the body length rule rejects.
  ignores: [(message) => message.includes('Signed-off-by: dependabot[bot]')],
};
