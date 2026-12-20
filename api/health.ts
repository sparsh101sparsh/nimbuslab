import type { VercelRequest, VercelResponse } from '@vercel/node';
import { execSync } from 'node:child_process';

function resolveCommitSha(): string {
  const envSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA;
  if (envSha && envSha.trim().length > 0) {
    return envSha.trim().slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed. Use GET.' });
    return;
  }

  const rollNo = process.env.ROLL_NUMBER?.trim() || 'UNSET';
  const problemNumber = Number(process.env.PROBLEM_NUMBER || 1);

  res.status(200).setHeader('Cache-Control', 'no-store').json({
    roll_no: rollNo,
    problem: Number.isFinite(problemNumber) ? problemNumber : 1,
    commit: resolveCommitSha(),
  });
}
