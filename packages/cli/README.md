# clario

Map how your code actually runs: entry points, call paths and features. Clario writes a portable `.cgraph` file that AI agents and tools can read instead of the whole repo.

```sh
npx clario scan                      # write project.cgraph
npx clario context auth              # short digest of a feature, for an AI agent
npx clario query callers signToken   # who calls a function
npx clario impact --base origin/main # which actions and features a branch touches
npx clario validate                  # check a .cgraph file
```

Needs Node 22 or newer. Clario reads your code and never runs it.

Full usage, config and the file format: https://github.com/mohammed-fandees/clario
