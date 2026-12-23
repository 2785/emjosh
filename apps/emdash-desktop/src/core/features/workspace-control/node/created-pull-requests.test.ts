import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createdPullRequestUrls, recordCreatedPullRequests } from './created-pull-requests';

const run = (command: string, outputText: string) => ({
  kind: 'execute-tool-call',
  command,
  outputText,
});

describe('createdPullRequestUrls', () => {
  it('finds the MRs and PRs that create commands opened, including grouped ones', () => {
    const history = {
      turns: [
        {
          items: [
            run(
              'git push && glab mr create --fill',
              'https://gitlab.com/acme/api/-/merge_requests/12\n'
            ),
            {
              kind: 'tool-group',
              children: [run('gh pr create -f', 'https://github.com/acme/ui/pull/3')],
            },
          ],
        },
      ],
    };

    expect(createdPullRequestUrls(history)).toEqual([
      'https://gitlab.com/acme/api/-/merge_requests/12',
      'https://github.com/acme/ui/pull/3',
    ]);
  });

  it('ignores MRs that were only mentioned or read', () => {
    const history = {
      turns: [
        {
          items: [
            run('glab mr view 4', 'https://gitlab.com/acme/api/-/merge_requests/4'),
            { kind: 'message', text: 'glab mr create https://github.com/acme/ui/pull/9' },
            run('gh pr create', 'remote: https://github.com/acme/ui/pull/new/branch'),
          ],
        },
      ],
    };

    expect(createdPullRequestUrls(history)).toEqual([]);
  });

  it('ignores a create command that is only text, such as a search for one', () => {
    const url = 'https://gitlab.com/acme/api/-/merge_requests/4';
    const history = [
      run("grep -rn 'glab mr create|merge_requests/4' history", url),
      run('python3 -c "\nsearch(\'x\')\nglab mr create"', url),
      run("cat > notes <<'EOF'\nglab mr create\nEOF", url),
      run('echo glab mr create', url),
      run('glab mr create --fill', `see ${url} for context`),
    ];

    expect(createdPullRequestUrls(history)).toEqual([]);
  });

  it('finds creates run with an env prefix, a heredoc description or a push option', () => {
    const history = [
      run(
        "env -u GITHUB_TOKEN gh pr create --body \"$(cat <<'EOF'\nit's done\nEOF\n)\"",
        'https://github.com/acme/ui/pull/3\n'
      ),
      run(
        'git push -o merge_request.create origin HEAD',
        'remote:   https://gitlab.com/acme/api/-/merge_requests/5        \n'
      ),
    ];

    expect(createdPullRequestUrls(history)).toEqual([
      'https://github.com/acme/ui/pull/3',
      'https://gitlab.com/acme/api/-/merge_requests/5',
    ]);
  });
});

describe('recordCreatedPullRequests', () => {
  it('links a chat’s workspace to what it opened and fetches only the new ones', async () => {
    const historyDir = await mkdtemp(join(tmpdir(), 'created-prs-'));
    await writeFile(
      join(historyDir, 'chat.json'),
      JSON.stringify([
        run(
          'glab mr create',
          'https://gitlab.com/acme/a/-/merge_requests/1\nhttps://gitlab.com/acme/b/-/merge_requests/2'
        ),
      ])
    );
    const link = vi.fn(async () => ['https://gitlab.com/acme/b/-/merge_requests/2']);
    const fetch = vi.fn(async () => {});

    await recordCreatedPullRequests(
      [
        { id: 'never-saved', taskId: 't0' },
        { id: 'chat', taskId: 't1' },
      ],
      { historyDir, link, fetch }
    );
    await rm(historyDir, { recursive: true });

    expect(link).toHaveBeenCalledExactlyOnceWith('t1', [
      'https://gitlab.com/acme/a/-/merge_requests/1',
      'https://gitlab.com/acme/b/-/merge_requests/2',
    ]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith({
      repositoryUrl: 'https://gitlab.com/acme/b',
      number: 2,
    });
  });
});
