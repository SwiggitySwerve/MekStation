// GitHub API calls through `gh`. Call from trusted default-branch code, never a PR checkout.
import { execFileSync } from 'node:child_process';

export function githubApi(method, route, body) {
  const args = ['api', '--method', method, route];
  if (body !== undefined) args.push('--input', '-');
  let output;
  try {
    output = execFileSync('gh', args, {
      encoding: 'utf8',
      input: body === undefined ? undefined : JSON.stringify(body),
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 30000,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    throw new Error(
      `GitHub API ${method} ${route} failed (exit ${error.status ?? 'timeout'})`,
    );
  }
  return output.trim() ? JSON.parse(output) : null;
}

export async function paginate(api, route, field) {
  const result = [];
  for (let page = 1; ; page += 1) {
    const response = await api(
      'GET',
      `${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`,
    );
    const rows = field ? response[field] : response;
    if (!Array.isArray(rows))
      throw new Error(`Invalid paginated response: ${field ?? 'array'}`);
    result.push(...rows);
    if (rows.length < 100) return result;
    if (page >= 100)
      throw new Error('Pagination safety limit exceeded; data incomplete');
  }
}
