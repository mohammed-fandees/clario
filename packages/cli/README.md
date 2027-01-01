<p align="center">
  <img src="https://raw.githubusercontent.com/mohammed-fandees/clario/main/docs/images/banner.png" alt="Clario: see what your AI actually built. The viewer lights the login path of a small app, one call at a time." />
</p>

# clario

**See what your AI actually built.** Clario reads your project, finds where it starts (routes, pages,
clicks, commands, files that run by themselves), follows every call from there and groups the paths
into features, in one portable file, `project.cgraph`. You read it in the viewer, your AI agent asks
it for one path at a time, and CI reads it on every pull request. Clario never runs your code.

```sh
npx clario scan                          # map the project into project.cgraph
npx clario view                          # watch an action's path light up, one call at a time
npx clario context                       # every feature and action, for you or an AI agent
npx clario context "POST /auth/login"    # one action: each call in order, with its arguments
npx clario query callers signToken       # who calls a function
npx clario impact --base origin/main     # the actions and features a branch touches
npx clario validate                      # check a .cgraph file against the format
```

For an agent, ask for one action: most take a few hundred tokens. A feature prints all of its actions,
and a big one can take tens of thousands.

Needs Node 22 or newer. Works on JavaScript and TypeScript projects, and knows Express, Hono, Next.js,
React, React Router, React Query and Commander.
[What it reads in each](https://clario.fandees.tech/docs/frameworks/).

<p align="center">
  <img src="https://raw.githubusercontent.com/mohammed-fandees/clario/main/docs/images/viewer.png" alt="The Clario viewer: the POST /auth/login path lit from the route through AuthService.login to findByEmail, with the function's code in the side panel" />
</p>

- **Documentation:** [clario.fandees.tech/docs](https://clario.fandees.tech/docs/), also
  [in Arabic](https://clario.fandees.tech/ar/docs/)
- **Source and the GitHub Action:** [github.com/mohammed-fandees/clario](https://github.com/mohammed-fandees/clario)
- **Changelog:** [CHANGELOG.md](https://github.com/mohammed-fandees/clario/blob/main/packages/cli/CHANGELOG.md)

Apache-2.0. "Clario" and its logo are trademarks of the project owner.
