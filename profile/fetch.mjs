import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is unset. Keeping any cached data. The renderer uses labeled sample data when there is no cache.');
  process.exit(0);
}

const { username } = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'));
const endpoint = 'https://api.github.com/graphql';

async function graphql(query, variables) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub GraphQL responded with HTTP ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors.map(({ message }) => message).join('\n'));
  return data;
}

const languageFields = `
  edges { size node { name color } }
  pageInfo { hasNextPage endCursor }
`;
const repositoryFields = `
  totalCount
  nodes {
    id stargazerCount
    languages(first: 30, orderBy: {field: SIZE, direction: DESC}) { ${languageFields} }
  }
  pageInfo { hasNextPage endCursor }
`;
const repositories = 'repositories(first: 50, after: $cursor, privacy: PUBLIC, ownerAffiliations: OWNER, isFork: false)';
const to = new Date();
const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() - 364));
const variables = { login: username, from: from.toISOString(), to: to.toISOString(), cursor: null };
const { user } = await graphql(`
  query Profile($login: String!, $from: DateTime!, $to: DateTime!, $cursor: String) {
    user(login: $login) {
      login
      followers { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions totalPullRequestContributions totalIssueContributions
        contributionCalendar {
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
      ${repositories} { ${repositoryFields} }
    }
  }
`, variables);
if (!user) throw new Error(`GitHub user ${username} could not be found`);

const repoCount = user.repositories.totalCount;
let page = user.repositories;
let stars = 0;
const languages = new Map();
function addLanguages(connection) {
  for (const { size, node } of connection.edges) {
    if (!languages.has(node.name)) languages.set(node.name, { name: node.name, color: node.color, bytes: 0 });
    languages.get(node.name).bytes += size;
  }
}
async function repositoryLanguages(repo) {
  let { languages: connection } = repo;
  addLanguages(connection);
  while (connection.pageInfo.hasNextPage) {
    const data = await graphql(`
      query MoreLanguages($id: ID!, $cursor: String!) {
        node(id: $id) { ... on Repository {
          languages(first: 50, after: $cursor, orderBy: {field: SIZE, direction: DESC}) { ${languageFields} }
        } }
      }
    `, { id: repo.id, cursor: connection.pageInfo.endCursor });
    connection = data.node.languages;
    addLanguages(connection);
  }
}
while (true) {
  for (const repo of page.nodes) {
    stars += repo.stargazerCount;
    await repositoryLanguages(repo);
  }
  if (!page.pageInfo.hasNextPage) break;
  const data = await graphql(`
    query MoreRepositories($login: String!, $cursor: String!) {
      user(login: $login) { ${repositories} { ${repositoryFields} } }
    }
  `, { login: username, cursor: page.pageInfo.endCursor });
  page = data.user.repositories;
}

const collection = user.contributionsCollection;
const firstDay = variables.from.slice(0, 10);
const lastDay = variables.to.slice(0, 10);
const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const days = collection.contributionCalendar.weeks.flatMap(({ contributionDays }) => contributionDays)
  .filter(day => day.date >= firstDay && day.date <= lastDay)
  .map(day => ({ date: day.date, count: day.contributionCount, level: Math.max(0, levels.indexOf(day.contributionLevel)) }))
  .sort((a, b) => a.date.localeCompare(b.date));

if (!days.length) throw new Error('GitHub did not return any calendar dates');

const result = {
  username: user.login,
  stats: {
    commits: collection.totalCommitContributions,
    prs: collection.totalPullRequestContributions,
    issues: collection.totalIssueContributions,
    stars,
    repos: repoCount,
    followers: user.followers.totalCount,
  },
  languages: [...languages.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name)),
  days,
};
const directory = new URL('./data/', import.meta.url);
const temporary = new URL(`github.${process.pid}.tmp`, directory);
await mkdir(directory, { recursive: true });
await writeFile(temporary, JSON.stringify(result, null, 2) + '\n');
await rename(temporary, new URL('github.json', directory));
console.log(`Fetched GitHub data for ${user.login}. ${days.length} calendar days, ${repoCount} public non-fork repositories.`);
