# Event sources

A user's script that reports what happens to merge and pull requests, so Emjosh doesn't poll for
them (Emjosh build only). Added under Settings → Integrations.

The contract is `apps/emdash-desktop/src/core/primitives/event-sources/api/protocol.ts`: one JSON
object per line, strictly validated. Invalid lines are dropped and shown on the settings card.

- A `.ts`/`.js` path runs with Emjosh's own Node (no dependencies, erasable TypeScript only), and
  gets `emjosh-events.d.ts` written beside it. Any other command runs in the user's shell.
- `hello.covers` lists URL prefixes; those repositories aren't polled while the script runs. They
  are dropped when it exits, or when it sends `covers: []`.
- A script that hits a problem it can't recover from (signed out, access refused) writes why to
  stderr and exits non-zero. One that stays running but reports nothing leaves its repositories
  unpolled.
- The full rules for authors are the header of `emjosh-events.d.ts`, which agents read with the
  `event_source_guide` tool.
- Emjosh writes `watch` lines naming the requests open workspaces care about. Reply with a
  `pull_request` for each, then `synced`, or they stay unknown until something happens to them.
- `change` reaches workspaces that watch that kind. Leave it out for state-only updates and for
  things the user did themselves.

```ts
import { createInterface } from 'node:readline';
import type { HostMessage, SourceMessage } from './emjosh-events';

const send = (message: SourceMessage) => console.log(JSON.stringify(message));

send({ v: 1, type: 'hello', covers: ['https://gitlab.com/acme/'] });
createInterface({ input: process.stdin }).on('line', (line) => {
  const { urls } = JSON.parse(line) as HostMessage;
  // Look each up and send its `pull_request`, then:
  send({ v: 1, type: 'synced' });
});
```
