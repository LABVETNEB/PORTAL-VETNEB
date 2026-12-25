#!/usr/bin/env node

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename, posix, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import {
  renderQualityGateImpactSummary,
  validateQualityGateImpact,
} from "./quality-gate-impact-validator.mjs";
import { APPROVED_EXTERNAL_ACTIONS } from "./workflow-security-policy.mjs";

const ROOT = resolve(process.cwd());
const EVENT_NAME = process.env.GITHUB_EVENT_NAME ?? "";
const EVENT_PATH = process.env.GITHUB_EVENT_PATH ?? "";
const SUMMARY_PATH = process.env.GITHUB_STEP_SUMMARY ?? "";
const GIT_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

export const CATEGORY_ORDER = [
  "backend",
  "frontend",
  "tests",
  "workflows/CI",
  "database/migrations",
  "documentation",
  "dependencies/lockfiles",
  "scripts/tooling",
  "repository configuration",
  "other",
];

const REQUIRED_SECTIONS = ["Summary", "Scope", "Validation", "Rollback"];
const SUPPORTING_CATEGORIES = new Set(["documentation", "tests"]);
const TRUSTED_DEPENDABOT_LOGIN = "dependabot[bot]";
const TRUSTED_DEPENDABOT_BRANCH_PREFIX = "dependabot/";
const DEPENDABOT_ALLOWED_PATH_PATTERNS = [
  /(^|\/)package\.json$/i,
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|npm-shrinkwrap\.json)$/i,
  /^\.github\/workflows\/[^/]+\.ya?ml$/i,
];
const VISUAL_BASELINE_PATH_RE = /^frontend\/e2e\/regression\/visual\/[^/]+-snapshots\/[^/]+\.png$/;
const DEPENDABOT_ACTIONS_BRANCH_PREFIX = "dependabot/github_actions/";
export const DEPENDABOT_ACTIONS_CONTRACT_TESTS = Object.freeze([
  "test/architecture/toolchain-contract.test.ts",
  "test/unit/infrastructure/frontend-ci-workflow.test.ts",
  "test/unit/infrastructure/supply-chain-governance-contract.test.ts",
  "test/unit/infrastructure/workflow-security-policy-contract.test.ts",
]);
const WORKFLOW_PATH_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/i;
const USES_LINE_RE =
  /^(\s*(?:-\s+)?uses:\s+)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_./-]+)?)@([0-9a-f]{40})(\s+#\s+\S.*)?$/;
const DIGEST_LINE_RE =
  /^(\s*\[\s*")(\.github\/workflows\/[^"/]+\.ya?ml)("\s*,\s*")([0-9a-f]{64})("\s*\],?\s*)$/;
const ACTION_REF_RE =
  /(?<![0-9a-fA-F])([0-9a-f]{40})(?![0-9a-fA-F])(\s+# v?\d[\w.-]*)?/g;
const SCOPE_LABEL_TO_CATEGORY = new Map([
  ["backend runtime", "backend"],
  ["frontend runtime", "frontend"],
  ["tests", "tests"],
  ["workflows/ci", "workflows/CI"],
  ["migrations/schema", "database/migrations"],
  ["docs", "documentation"],
  ["dependencies", "dependencies/lockfiles"],
  ["scripts/tooling", "scripts/tooling"],
  ["repository configuration", "repository configuration"],
  ["other", "other"],
]);

const SENSITIVE_PATH_PATTERNS = [
  /(^|\/)\.env(?:[./_-].*)?$/i,
  /(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)(credentials?|service-account|firebase-service-account)[^/]*\.json$/i,
  /(^|\/)(secret|secrets)[^/]*\.(json|ya?ml|txt)$/i,
  /(^|\/).*(private|prod|production).*\.(pem|key|p12|pfx)$/i,
  /(^|\/).*(prod|production|dump|backup).*\.(sql|dump|bak|backup)$/i,
];

const SECRET_PATTERNS = [
  {
    category: "private key block",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
    candidateGroup: null,
  },
  {
    category: "GitHub token",
    pattern: /\bgh[pousr]_[A-Za-z0-9_]{36,255}\b/,
    candidateGroup: 0,
  },
  {
    category: "GitHub fine-grained token",
    pattern: /\bgithub_pat_[A-Za-z0-9_]{22}_[A-Za-z0-9_]{59,255}\b/,
    candidateGroup: 0,
  },
  {
    category: "AWS access key",
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
    candidateGroup: 0,
  },
  {
    category: "Google API key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/,
    candidateGroup: 0,
  },
  {
    category: "Stripe live secret key",
    pattern: /\bsk_live_[0-9A-Za-z]{24,}\b/,
    candidateGroup: 0,
  },
  {
    category: "OpenAI project key",
    pattern: /\bsk-proj-[A-Za-z0-9_-]{20,}\b/,
    candidateGroup: 0,
  },
  {
    category: "Supabase secret key",
    pattern: /\bsb_secret_[A-Za-z0-9_-]{20,}_[A-Za-z0-9_-]{6,}\b/,
    candidateGroup: 0,
  },
  {
    category: "production credential URL",
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:@\s/]+:([^@\s]+)@[^/\s]+/i,
    candidateGroup: 1,
    credentialUrl: true,
  },
  {
    category: "SMTP credential URL",
    pattern: /\bsmtps?:\/\/[^:@\s/]+:([^@\s]+)@[^/\s]+/i,
    candidateGroup: 1,
    credentialUrl: true,
  },
  {
    category: "explicit production secret assignment",
    pattern:
      /\b(?:PROD|PRODUCTION)_[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|API_KEY)\s*[:=]\s*["']?([A-Za-z0-9_./+=-]{16,})(?=["'\s,;}]|$)/i,
    candidateGroup: 1,
  },
];

const PLACEHOLDER_RE =
  /(example|placeholder|dummy|fake|sample|changeme|change-me|your[_-]|xxx|xxxxx|<[^>]+>|\.\.\.|localhost|127\.0\.0\.1|example\.com)/i;
// Credential-URL exemption policy (narrow by construction).
//
// A DSN is exempt only when its HOST proves the URL is not production, or
// when its PASSWORD is itself a placeholder (the detector's historical rule,
// preserved unchanged). The username is deliberately NOT consulted: a
// placeholder-looking account name says nothing about whether the password
// beside it is a real secret, so `dummyuser:<strong password>@real-host`
// stays a finding.
//
// Host matching is structural — exact hostname or true domain suffix — never
// a substring test. That distinction is the whole point: `db.examplehealth.com`
// and `postgres.example-labs.net` merely contain the letters "example" and are
// ordinary production-shaped hosts, so they must keep flagging.
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

// RFC 2606 §3 reserves these second-level domains for documentation and
// examples; they can never be a real deployment target. `.invalid`/`.test`
// are intentionally absent: the repository already uses `mail.internal.invalid`
// as a *detected* SMTP fixture, and exempting that TLD would silently retire
// an existing positive-detection contract.
const RESERVED_DOCUMENTATION_DOMAINS = [
  "example.com",
  "example.net",
  "example.org",
];

const CREDENTIAL_URL_RE =
  /^([a-z0-9+.-]+):\/\/([^:@\s/]+):([^@\s]+)@(\[[^\]\s]+\]|[^/\s:]+)(?::(\d+))?/i;

function parseCredentialUrl(matchedText) {
  const parts = CREDENTIAL_URL_RE.exec(matchedText);
  if (!parts) return null;

  return {
    scheme: parts[1],
    username: parts[2],
    password: parts[3],
    host: parts[4].replace(/^\[|\]$/g, "").toLowerCase(),
  };
}

function isNonProductionHost(host) {
  if (LOOPBACK_HOSTS.has(host)) return true;

  return RESERVED_DOCUMENTATION_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/**
 * True when a matched credential URL is provably a non-production fixture.
 * Falls back to flagging whenever the URL cannot be parsed, so an unusual
 * shape fails closed rather than silently escaping the scan.
 */
function credentialUrlIsExempt(matchedText, password) {
  const parsed = parseCredentialUrl(matchedText);
  if (!parsed) return false;

  return isNonProductionHost(parsed.host) || PLACEHOLDER_RE.test(password);
}

const ARCHITECTURE_PLACEHOLDER_RE =
  /(placeholder|dummy|sample|changeme|change-me|your[_-]|xxx|xxxxx|<[^>]+>|\.\.\.|\bTODO\b|\bTBD\b|template)/i;
const JWT_RE =
  /\b[A-Za-z0-9_-]{2,1024}\.([A-Za-z0-9_-]{2,4096})\.[A-Za-z0-9_-]{2,2048}\b/g;
const ASSIGNED_SERVICE_ROLE_JWT_RE =
  /\b(?:SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY)\b["']?\s*[:=]\s*["']?[A-Za-z0-9_-]{2,1024}\.[A-Za-z0-9_-]{2,4096}\.[A-Za-z0-9_-]{2,2048}(?=["'\s,;}]|$)/i;
const RENDER_ASSIGNMENT_RE =
  /\b(?:RENDER_API_KEY|RENDER_API_TOKEN)\b["']?\s*[:=]\s*(["']?)([A-Za-z0-9_+/=-]{24,256})\1(?=[\s,;}]|$)/i;
const SMTP_ASSIGNMENT_RE =
  /\b(?:SMTP_PASSWORD|SMTP_PASS|SMTP_TOKEN|SMTP_API_KEY|MAIL_PASSWORD|EMAIL_PASSWORD)\b["']?\s*[:=]\s*(["']?)([^\s"',;}{]{16,256})\1(?=[\s,;}]|$)/i;

function runGit(args, check = false) {
  const result = spawnSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  });

  if (result.error) throw result.error;
  if (check && result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `git ${args.join(" ")} failed`).trim());
  }
  return result;
}

function ensureCommit(sha) {
  return /^[0-9a-f]{40}$/i.test(sha) && runGit(["cat-file", "-e", `${sha}^{commit}`]).status === 0;
}

function shortSha(sha) {
  return sha ? sha.slice(0, 12) : "(missing)";
}

function normalizePath(value) {
  return value.replaceAll("\\", "/");
}

function normalizeLabel(value) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function looksLikeCredential(
  value,
  {
    minimumLength,
    minimumCharacterClasses,
    minimumDistinctCharacters,
  },
) {
  if (value.length < minimumLength || PLACEHOLDER_RE.test(value)) return false;
  const characterClasses = [
    /[a-z]/.test(value),
    /[A-Z]/.test(value),
    /\d/.test(value),
    /[^A-Za-z0-9]/.test(value),
  ].filter(Boolean).length;
  return (
    characterClasses >= minimumCharacterClasses &&
    new Set(value).size >= minimumDistinctCharacters
  );
}

function jwtPayloadHasServiceRole(payloadSegment) {
  if (payloadSegment.length > 4096) return false;

  try {
    const payloadBytes = Buffer.from(payloadSegment, "base64url");
    if (payloadBytes.length === 0 || payloadBytes.length > 4096) return false;
    const payload = JSON.parse(payloadBytes.toString("utf8"));
    return (
      payload !== null &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      payload.role === "service_role"
    );
  } catch {
    return false;
  }
}

export function detectSecretPattern(lineText) {
  for (const { category, pattern, candidateGroup, credentialUrl } of SECRET_PATTERNS) {
    const match = pattern.exec(lineText);
    if (!match) continue;

    if (candidateGroup === null) {
      return category;
    }

    // URL-shaped patterns are decided structurally (host / password), because
    // their placeholder signal usually lives in the host, which the password
    // capture group never contains. Everything else keeps the original rule:
    // the placeholder test applies to the captured secret value alone, so a
    // placeholder word elsewhere on the line cannot suppress a real finding.
    const exempt = credentialUrl
      ? credentialUrlIsExempt(match[0], match[candidateGroup])
      : PLACEHOLDER_RE.test(match[candidateGroup]);

    if (!exempt) {
      return category;
    }
  }

  if (ASSIGNED_SERVICE_ROLE_JWT_RE.test(lineText)) {
    return "Supabase service_role JWT";
  }

  for (const match of lineText.matchAll(JWT_RE)) {
    if (jwtPayloadHasServiceRole(match[1])) {
      return "Supabase service_role JWT";
    }
  }

  const renderAssignment = RENDER_ASSIGNMENT_RE.exec(lineText);
  if (
    renderAssignment &&
    looksLikeCredential(renderAssignment[2], {
      minimumLength: 24,
      minimumCharacterClasses: 2,
      minimumDistinctCharacters: 8,
    })
  ) {
    return "Render API credential";
  }

  const smtpAssignment = SMTP_ASSIGNMENT_RE.exec(lineText);
  if (
    smtpAssignment &&
    looksLikeCredential(smtpAssignment[2], {
      minimumLength: 16,
      minimumCharacterClasses: 1,
      minimumDistinctCharacters: 8,
    })
  ) {
    return "SMTP credential";
  }

  return null;
}

export function extractSection(body, sectionName) {
  const heading = new RegExp(`^\\s*##\\s+${escapeRegExp(sectionName)}\\s*$`, "im");
  const headingMatch = heading.exec(body);
  if (!headingMatch) return "";

  const sectionStart = headingMatch.index + headingMatch[0].length;
  const remainder = body.slice(sectionStart);
  const nextHeading = /^\s*##\s+/m.exec(remainder);
  return nextHeading ? remainder.slice(0, nextHeading.index) : remainder;
}

function sectionPresent(body, sectionName) {
  return new RegExp(`^\\s*##\\s+${escapeRegExp(sectionName)}\\s*$`, "im").test(body);
}

export function classifyPath(inputPath) {
  const lower = normalizePath(inputPath).toLowerCase();
  const name = basename(lower);

  if (lower.startsWith(".github/workflows/")) return "workflows/CI";
  if (
    [
      "scripts/governance/pr-governance-validator.mjs",
      "scripts/governance/pr-governance-validator.d.mts",
      "scripts/governance/quality-gate-impact-policy.mjs",
      "scripts/governance/quality-gate-impact-policy.d.mts",
      "scripts/governance/workflow-security-policy.mjs",
      "scripts/governance/workflow-security-policy.d.mts",
      "scripts/governance/workflow-security-validator.mjs",
      "scripts/governance/workflow-security-validator.d.mts",
    ].includes(lower)
  ) {
    return "workflows/CI";
  }
  if (lower.startsWith("frontend/")) return "frontend";
  if (lower.startsWith("server/")) return "backend";
  if (lower.startsWith("test/") || lower.includes("/test/") || lower.includes("/tests/")) return "tests";
  if (/(^|[._-])(test|spec)\.[cm]?[jt]sx?$/.test(name)) return "tests";
  if (lower.startsWith("drizzle/") || lower.includes("migration") || name === "drizzle.config.ts") {
    return "database/migrations";
  }
  if (lower.startsWith("docs/") || lower.endsWith(".md")) return "documentation";
  if (
    [
      "package.json",
      "package-lock.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "yarn.lock",
      "npm-shrinkwrap.json",
    ].includes(name)
  ) {
    return "dependencies/lockfiles";
  }
  if (lower.startsWith("scripts/") || lower.startsWith("tools/")) return "scripts/tooling";
  if (
    lower.startsWith(".github/") ||
    lower.startsWith(".vscode/") ||
    [".gitignore", ".gitattributes", ".npmrc", ".pnpmrc", ".cursorignore", "agents.md", "tsconfig.json"].includes(name)
  ) {
    return "repository configuration";
  }
  return "other";
}

export function derivePrimaryCategories(inputCategories) {
  const categories = [...new Set(inputCategories)];
  const core = categories.filter((category) => !SUPPORTING_CATEGORIES.has(category));
  if (core.length > 0) return core;
  if (categories.includes("tests")) return ["tests"];
  if (categories.includes("documentation")) return ["documentation"];
  return categories;
}

export function isTrustedDependabotPullRequest(event) {
  const pullRequest = event?.pull_request;
  const authorLogin = pullRequest?.user?.login ?? "";
  const headRef = pullRequest?.head?.ref ?? "";
  const headRepository = pullRequest?.head?.repo?.full_name ?? "";
  const baseRepository = pullRequest?.base?.repo?.full_name ?? "";

  return (
    authorLogin === TRUSTED_DEPENDABOT_LOGIN &&
    headRef.startsWith(TRUSTED_DEPENDABOT_BRANCH_PREFIX) &&
    Boolean(headRepository) &&
    headRepository === baseRepository
  );
}

function isApprovedActionPath(actionPath) {
  const repository = actionPath.split("/").slice(0, 2).join("/");
  return APPROVED_EXTERNAL_ACTIONS.some((action) => action.repository === repository);
}

function compareWorkflowReferences(path, baseText, headText) {
  const failures = [];
  const replacements = new Map();
  const baseLines = baseText.split("\n");
  const headLines = headText.split("\n");

  if (baseLines.length !== headLines.length) {
    failures.push(`${path}: line count changed; only in-place action reference updates are permitted.`);
    return { failures, replacements };
  }

  for (let index = 0; index < baseLines.length; index += 1) {
    const before = baseLines[index];
    const after = headLines[index];
    if (before === after) continue;

    const location = `${path}:${index + 1}`;
    if (before.endsWith("\r") !== after.endsWith("\r")) {
      failures.push(`${location}: line ending changed.`);
      continue;
    }

    const oldMatch = USES_LINE_RE.exec(before.replace(/\r$/, ""));
    const newMatch = USES_LINE_RE.exec(after.replace(/\r$/, ""));
    if (!oldMatch || !newMatch) {
      failures.push(`${location}: change is not a full-SHA pinned \`uses:\` reference update.`);
      continue;
    }
    if (oldMatch[1] !== newMatch[1] || oldMatch[2] !== newMatch[2]) {
      failures.push(`${location}: the action identity or line structure changed.`);
      continue;
    }
    if (oldMatch[3] === newMatch[3]) {
      failures.push(`${location}: the pinned SHA did not change.`);
      continue;
    }
    if (!isApprovedActionPath(newMatch[2])) {
      failures.push(`${location}: action ${newMatch[2]} is not in the approved external action allowlist.`);
      continue;
    }

    const key = `${newMatch[2]}@${oldMatch[3]}`;
    const previous = replacements.get(key);
    if (previous !== undefined && previous !== newMatch[3]) {
      failures.push(`${location}: ${key} maps to more than one new SHA.`);
      continue;
    }
    replacements.set(key, newMatch[3]);
  }

  if (failures.length === 0 && replacements.size === 0) {
    failures.push(`${path}: no pinned action reference change was found.`);
  }
  return { failures, replacements };
}

function extractActionRefs(line) {
  const refs = [];
  const text = line.replace(ACTION_REF_RE, (match, sha, label, offset) => {
    const action = /([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_./-]+)?)@$/.exec(
      line.slice(0, offset),
    );
    refs.push({ action: action?.[1] ?? null, sha, label: label ?? "" });
    return "\u0000REF";
  });
  return { text, refs };
}

function compareContractTest(path, baseText, headText, replacements, headWorkflows) {
  const failures = [];
  const baseLines = baseText.split("\n");
  const headLines = headText.split("\n");

  if (baseLines.length !== headLines.length) {
    failures.push(`${path}: line count changed; only reference and digest lines may change.`);
    return failures;
  }

  for (let index = 0; index < baseLines.length; index += 1) {
    const before = baseLines[index];
    const after = headLines[index];
    if (before === after) continue;

    const location = `${path}:${index + 1}`;
    const oldDigest = DIGEST_LINE_RE.exec(before.replace(/\r$/, ""));
    const newDigest = DIGEST_LINE_RE.exec(after.replace(/\r$/, ""));
    if (oldDigest && newDigest) {
      const workflow = newDigest[2];
      const actual = headWorkflows.has(workflow)
        ? createHash("sha256").update(headWorkflows.get(workflow), "utf8").digest("hex")
        : null;
      if (
        before.endsWith("\r") !== after.endsWith("\r") ||
        oldDigest[1] !== newDigest[1] ||
        oldDigest[2] !== workflow ||
        oldDigest[3] !== newDigest[3] ||
        oldDigest[5] !== newDigest[5]
      ) {
        failures.push(`${location}: digest line structure changed.`);
      } else if (actual === null) {
        failures.push(`${location}: digest changed for ${workflow}, which this pull request does not modify.`);
      } else if (newDigest[4] !== actual) {
        failures.push(`${location}: digest for ${workflow} does not match the real workflow content.`);
      }
      continue;
    }

    const oldRefs = extractActionRefs(before);
    const newRefs = extractActionRefs(after);
    if (
      oldRefs.refs.length === 0 ||
      oldRefs.text !== newRefs.text ||
      oldRefs.refs.length !== newRefs.refs.length
    ) {
      failures.push(`${location}: change is not limited to expected action references or reviewed digests.`);
      continue;
    }

    let changed = false;
    let valid = true;
    oldRefs.refs.forEach((oldRef, position) => {
      const newRef = newRefs.refs[position];
      if (oldRef.action !== newRef.action || oldRef.action === null) {
        valid = false;
      } else if (oldRef.sha === newRef.sha) {
        if (oldRef.label !== newRef.label) valid = false;
      } else if (replacements.get(`${oldRef.action}@${oldRef.sha}`) === newRef.sha) {
        changed = true;
      } else {
        valid = false;
      }
    });
    if (!valid || !changed) {
      failures.push(`${location}: action reference does not match a verified workflow reference update.`);
    }
  }

  return failures;
}

export function evaluateDependabotActionsRealignment({
  event,
  entries,
  baseSha,
  headSha,
  readBlob,
}) {
  const failures = [];
  const details = [];

  if (!isTrustedDependabotPullRequest(event)) {
    failures.push("Contract realignment requires a trusted Dependabot pull request.");
    return { failures, details };
  }
  const headRef = event?.pull_request?.head?.ref ?? "";
  if (!headRef.startsWith(DEPENDABOT_ACTIONS_BRANCH_PREFIX)) {
    failures.push(
      `Contract realignment requires a ${DEPENDABOT_ACTIONS_BRANCH_PREFIX}* Dependabot branch.`,
    );
    return { failures, details };
  }
  if (typeof readBlob !== "function" || !baseSha || !headSha) {
    failures.push("Contract realignment requires readable base and head file contents.");
    return { failures, details };
  }

  const workflowEntries = [];
  const testEntries = [];
  for (const entry of entries) {
    const path = normalizePath(entry.path);
    if (entry.status !== "M") {
      failures.push(`${entry.display ?? path}: additions, deletions, renames and copies are not permitted.`);
    } else if (WORKFLOW_PATH_RE.test(path)) {
      workflowEntries.push(path);
    } else if (DEPENDABOT_ACTIONS_CONTRACT_TESTS.includes(path)) {
      testEntries.push(path);
    } else {
      failures.push(`${path}: not a workflow or an allowed contract test.`);
    }
  }
  if (failures.length > 0) return { failures, details };
  if (workflowEntries.length === 0) {
    failures.push("Contract realignment requires at least one modified workflow.");
    return { failures, details };
  }

  const replacements = new Map();
  const headWorkflows = new Map();
  for (const path of workflowEntries) {
    const baseText = readBlob(baseSha, path);
    const headText = readBlob(headSha, path);
    if (typeof baseText !== "string" || typeof headText !== "string") {
      failures.push(`${path}: base or head content is unavailable.`);
      continue;
    }
    const result = compareWorkflowReferences(path, baseText, headText);
    failures.push(...result.failures);
    result.replacements.forEach((value, key) => {
      const previous = replacements.get(key);
      if (previous !== undefined && previous !== value) {
        failures.push(`${path}: ${key} maps to more than one new SHA across workflows.`);
      }
      replacements.set(key, value);
    });
    headWorkflows.set(path, headText);
  }
  if (failures.length > 0) return { failures, details };

  for (const path of testEntries) {
    const baseText = readBlob(baseSha, path);
    const headText = readBlob(headSha, path);
    if (typeof baseText !== "string" || typeof headText !== "string") {
      failures.push(`${path}: base or head content is unavailable.`);
      continue;
    }
    failures.push(...compareContractTest(path, baseText, headText, replacements, headWorkflows));
  }

  if (failures.length === 0) {
    details.push(
      `Verified ${replacements.size} action reference update(s) across ${workflowEntries.length} workflow(s) and ${testEntries.length} contract test(s).`,
    );
  }
  return { failures, details };
}

function playwrightVersionChanged({ entries, baseSha, headSha, readBlob }) {
  const manifest = "frontend/package.json";
  if (!entries.some((entry) => normalizePath(entry.path) === manifest)) return false;
  if (typeof readBlob !== "function" || !baseSha || !headSha) return false;

  const [before, after] = [baseSha, headSha].map((sha) => {
    try {
      return JSON.parse(readBlob(sha, manifest))?.devDependencies?.["@playwright/test"];
    } catch {
      return undefined;
    }
  });

  return Boolean(before) && Boolean(after) && before !== after;
}

export function evaluateDependabotAutomationContract({
  event,
  entries,
  baseSha,
  headSha,
  readBlob,
}) {
  const failures = [];
  const details = [];

  if (!isTrustedDependabotPullRequest(event)) {
    failures.push(
      "Automated metadata inference requires a same-repository pull request authored by dependabot[bot] from a dependabot/* branch.",
    );

    return {
      failures,
      details,
      primary: [],
      realigned: false,
    };
  }

  const hasContractTests = entries.some((entry) =>
    DEPENDABOT_ACTIONS_CONTRACT_TESTS.includes(normalizePath(entry.path)),
  );
  let realigned = false;
  if (hasContractTests) {
    const realignment = evaluateDependabotActionsRealignment({
      event,
      entries,
      baseSha,
      headSha,
      readBlob,
    });
    realigned = realignment.failures.length === 0;
    if (!realigned) failures.push(...realignment.failures);
    details.push(...realignment.details);
  }

  const baselinesAllowed = playwrightVersionChanged({ entries, baseSha, headSha, readBlob });
  const unsupportedEntries = entries.filter(
    (entry) =>
      entry.status !== "M" ||
      !(
        DEPENDABOT_ALLOWED_PATH_PATTERNS.some((pattern) =>
          pattern.test(normalizePath(entry.path)),
        ) ||
        (realigned && DEPENDABOT_ACTIONS_CONTRACT_TESTS.includes(normalizePath(entry.path))) ||
        (baselinesAllowed && VISUAL_BASELINE_PATH_RE.test(normalizePath(entry.path)))
      ),
  );

  if (unsupportedEntries.length > 0) {
    failures.push(
      `Trusted Dependabot metadata inference only permits modified package manifests, lockfiles, GitHub Actions workflows, or visual baselines alongside a @playwright/test update. Unsupported change(s): ${unsupportedEntries
        .map((entry) => entry.display ?? entry.path)
        .join("; ")}.`,
    );
  }

  const primary = derivePrimaryCategories(
    entries.map((entry) => classifyPath(entry.path)),
  );

  if (primary.length === 0) {
    failures.push(
      "Cannot derive a governed scope for the trusted Dependabot pull request.",
    );
  }

  details.push(
    `Trusted Dependabot author: ${TRUSTED_DEPENDABOT_LOGIN}.`,
    `Trusted branch prefix: ${TRUSTED_DEPENDABOT_BRANCH_PREFIX}.`,
    `Automatically inferred primary categories: ${primary.join(", ") || "(none)"}.`,
    "Automated metadata inference does not skip diff, sensitive-path, secret, Markdown, or quality-gate validation.",
  );

  return {
    failures,
    details,
    primary,
    realigned: realigned && failures.length === 0,
  };
}

function parseScopeCheckboxes(scopeText) {
  const selected = [];
  const unknown = [];
  let exceptionChecked = false;

  for (const match of scopeText.matchAll(/^\s*-\s*\[([ xX])\]\s+(.+?)\s*$/gm)) {
    if (match[1].toLowerCase() !== "x") continue;
    const label = normalizeLabel(match[2]);

    if (label.startsWith("mixed-scope exception")) {
      exceptionChecked = true;
      continue;
    }

    const category = SCOPE_LABEL_TO_CATEGORY.get(label);
    if (category) selected.push(category);
    else unknown.push(match[2].trim());
  }

  return { selected: [...new Set(selected)], unknown, exceptionChecked };
}

function meaningfulText(value) {
  return value
    .replace(/<!--.*?-->/gs, " ")
    .replace(/[`*_>#\-[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sameSet(left, right) {
  return left.length === right.length && left.every((value) => new Set(right).has(value));
}

function architectureEntryPaths(entry) {
  return [entry.path, entry.oldPath, entry.newPath]
    .filter(Boolean)
    .map(normalizePath);
}

export function requiresArchitectureDecision(entries) {
  return entries.some((entry) => {
    const paths = architectureEntryPaths(entry);
    if (
      paths.some(
        (entryPath) =>
          entryPath.startsWith("drizzle/") ||
          entryPath.startsWith(".github/workflows/"),
      )
    ) {
      return true;
    }

    const status = entry.status?.[0] ?? "";
    if (
      ["A", "D", "R", "C"].includes(status) &&
      paths.some((entryPath) => entryPath.startsWith("server/"))
    ) {
      return true;
    }

    return (
      status === "M" &&
      paths.some((entryPath) => /^server\/[^/]+\.ts$/.test(entryPath))
    );
  });
}

function extractArchitectureField(section, fieldName) {
  const field = new RegExp(`^\\s*-\\s*${escapeRegExp(fieldName)}\\s*:\\s*(.*)$`, "im");
  const match = field.exec(section);
  if (!match) return "";

  const remainder = section.slice(match.index + match[0].length);
  const nextField = /^\s*-\s*(?:Reference|Justification)\s*:/im.exec(remainder);
  return `${match[1]}\n${nextField ? remainder.slice(0, nextField.index) : remainder}`.trim();
}

function validateArchitectureReference(reference, rootDir) {
  const failures = [];
  const links = [...reference.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)];

  if (links.length !== 1 || meaningfulText(reference).length === 0) {
    return ["Architecture Decision Reference must contain exactly one Markdown link to an ADR/RFC."];
  }
  if (
    /<!--|-->/.test(reference) ||
    ARCHITECTURE_PLACEHOLDER_RE.test(reference)
  ) {
    return ["Architecture Decision Reference cannot contain template comments or placeholders."];
  }

  const target = extractLinkTarget(links[0][1]);
  if (
    !target ||
    target.startsWith("/") ||
    target.startsWith("//") ||
    target.startsWith("#") ||
    /^[a-z][a-z0-9+.-]*:/i.test(target) ||
    /^[A-Za-z]:/.test(target) ||
    target.includes("\\")
  ) {
    return ["Architecture Decision Reference must use a repository-relative Markdown path."];
  }

  let decoded;
  try {
    decoded = decodeURIComponent(target.split("#", 1)[0].split("?", 1)[0]);
  } catch {
    return ["Architecture Decision Reference contains an invalid encoded path."];
  }

  if (!decoded || decoded.includes("\\")) {
    return ["Architecture Decision Reference must use a repository-relative Markdown path."];
  }

  const repoPath = posix.normalize(decoded.replace(/^\.\//, ""));
  const candidate = resolve(rootDir, repoPath);
  const resolvedRoot = resolve(rootDir);
  const rootPrefix = resolvedRoot.endsWith(sep)
    ? resolvedRoot
    : `${resolvedRoot}${sep}`;

  if (
    (candidate !== resolvedRoot && !candidate.startsWith(rootPrefix)) ||
    repoPath === ".." ||
    repoPath.startsWith("../")
  ) {
    failures.push("Architecture Decision Reference cannot leave the repository.");
  } else if (!repoPath.toLowerCase().startsWith("docs/")) {
    failures.push("Architecture Decision Reference must point below docs/.");
  } else if (!repoPath.toLowerCase().endsWith(".md")) {
    failures.push("Architecture Decision Reference must point to a Markdown file.");
  } else if (
    !/(^|[-_/])(adr|rfc)([-_/.]|$)/i.test(repoPath) ||
    /template/i.test(repoPath)
  ) {
    failures.push("Architecture Decision Reference must clearly identify an ADR or RFC.");
  } else if (!existsSync(candidate)) {
    failures.push("Architecture Decision Reference must point to an existing file.");
  }

  return failures;
}

export function evaluateArchitectureDecisionContract({
  body,
  entries,
  rootDir,
  trustedDependabot,
  verifiedActionsRealignment = false,
}) {
  const failures = [];
  const details = [];
  const required = requiresArchitectureDecision(entries);

  details.push(`Architecture trigger: ${required}.`);
  if (!required) {
    details.push("No architectural path trigger was detected.");
    return { status: "N/A", failures, details };
  }

  const trustedWorkflowOnly =
    trustedDependabot &&
    entries.length > 0 &&
    entries.every(
      (entry) =>
        entry.status === "M" &&
        normalizePath(entry.path).startsWith(".github/workflows/"),
    );

  if (trustedWorkflowOnly) {
    details.push("Architecture Decision: N/A — trusted dependency automation.");
    return { status: "N/A", failures, details };
  }

  if (
    trustedDependabot &&
    verifiedActionsRealignment === true &&
    entries.length > 0 &&
    entries.every(
      (entry) =>
        entry.status === "M" &&
        (normalizePath(entry.path).startsWith(".github/workflows/") ||
          DEPENDABOT_ACTIONS_CONTRACT_TESTS.includes(normalizePath(entry.path))),
    )
  ) {
    details.push(
      "Architecture Decision: N/A — trusted dependency automation with verified action reference realignment.",
    );
    return { status: "N/A", failures, details };
  }

  if (!sectionPresent(body, "Architecture Decision")) {
    failures.push(
      "Missing required ## Architecture Decision section for an architectural change.",
    );
    return { status: "FAIL", failures, details };
  }

  const section = extractSection(body, "Architecture Decision");
  const selected = [];
  for (const match of section.matchAll(/^\s*-\s*\[([ xX])\]\s+(ADR\/RFC linked|Not applicable)\s*$/gim)) {
    if (match[1].toLowerCase() === "x") selected.push(normalizeLabel(match[2]));
  }

  if (selected.length !== 1) {
    failures.push(
      "Architecture Decision must select exactly one option: ADR/RFC linked or Not applicable.",
    );
  }
  if (/<!--|-->/.test(section)) {
    failures.push(
      "Architecture Decision must not retain HTML template comments when the gate applies.",
    );
  }

  if (selected.length === 1 && selected[0] === "adr/rfc linked") {
    failures.push(
      ...validateArchitectureReference(
        extractArchitectureField(section, "Reference"),
        rootDir,
      ),
    );
  }

  if (selected.length === 1 && selected[0] === "not applicable") {
    const justification = extractArchitectureField(section, "Justification");
    if (
      meaningfulText(justification).length < 80 ||
      /<!--|-->/.test(justification) ||
      ARCHITECTURE_PLACEHOLDER_RE.test(justification)
    ) {
      failures.push(
        "Architecture Decision Not applicable requires a substantive justification of at least 80 meaningful characters without comments or placeholders.",
      );
    }
  }

  if (failures.length === 0) {
    details.push(
      selected[0] === "adr/rfc linked"
        ? "A repository-local ADR/RFC reference was validated."
        : "A substantive Not applicable justification was validated.",
    );
  }

  return {
    status: failures.length === 0 ? "PASS" : "FAIL",
    failures,
    details,
  };
}

export function evaluateScopeContract({ body, categories }) {
  const failures = [];
  const primary = derivePrimaryCategories(categories);
  const { selected, unknown, exceptionChecked } = parseScopeCheckboxes(extractSection(body, "Scope"));
  const details = [
    `Detected primary categories: ${primary.join(", ") || "(none)"}.`,
    `Declared scope categories: ${selected.join(", ") || "(none)"}.`,
    `Mixed-scope exception: ${exceptionChecked}.`,
  ];

  if (unknown.length > 0) failures.push(`Unknown checked scope option(s): ${unknown.join(", ")}.`);
  if (selected.length === 0) failures.push("Select at least one recognized scope checkbox in the Scope section.");
  if (primary.length === 0) failures.push("Cannot derive a governed scope from the changed-file categories.");

  if (!exceptionChecked) {
    if (primary.length > 1) {
      failures.push(
        `Multiple primary scopes detected (${primary.join(", ")}); check the mixed-scope exception and add a substantive Mixed-Scope Justification section.`,
      );
    }
    if (selected.length !== 1) {
      failures.push("Exactly one scope checkbox must be selected when no mixed-scope exception is declared.");
    }
    if (primary.length === 1 && selected.length === 1 && primary[0] !== selected[0]) {
      failures.push(`Declared scope ${selected[0]} does not match detected scope ${primary[0]}.`);
    }
  }

  if (exceptionChecked) {
    if (primary.length < 2) {
      failures.push("Mixed-scope exception is only valid when at least two primary scopes are detected.");
    }
    if (selected.length < 2) {
      failures.push("Mixed-scope exception requires selecting every affected primary scope.");
    }
    if (!sameSet(selected, primary)) {
      failures.push(
        `Mixed-scope declaration must match detected primary scopes exactly. Declared: ${selected.join(", ") || "(none)"}; detected: ${primary.join(", ") || "(none)"}.`,
      );
    }
    if (meaningfulText(extractSection(body, "Mixed-Scope Justification")).length < 80) {
      failures.push(
        "Mixed-scope exception requires a substantive ## Mixed-Scope Justification section of at least 80 meaningful characters.",
      );
    }
  }

  if (
    primary.includes("other") &&
    meaningfulText(extractSection(body, "Other Scope Detail")).length < 40
  ) {
    failures.push(
      "Changes classified as other require a substantive ## Other Scope Detail section of at least 40 meaningful characters.",
    );
  }

  return { failures, details, primary, selected, exceptionChecked };
}

function readEvent() {
  return EVENT_PATH ? JSON.parse(readFileSync(EVENT_PATH, "utf8")) : {};
}

function determineRange(event, fail, detail) {
  if (EVENT_NAME === "pull_request") {
    const baseSha = event.pull_request?.base?.sha?.trim?.() ?? "";
    const headSha = event.pull_request?.head?.sha?.trim?.() ?? "";
    if (!baseSha || !headSha) fail("scope", "Cannot determine pull_request base/head SHA.");
    if (baseSha && !ensureCommit(baseSha)) fail("scope", `Base SHA ${shortSha(baseSha)} is unavailable.`);
    if (headSha && !ensureCommit(headSha)) fail("scope", `Head SHA ${shortSha(headSha)} is unavailable.`);
    return [baseSha, headSha];
  }

  if (EVENT_NAME === "workflow_dispatch") {
    const headSha = runGit(["rev-parse", "HEAD"], true).stdout.trim();
    const parent = runGit(["rev-parse", "HEAD^"]);
    if (parent.status !== 0) {
      fail("scope", "workflow_dispatch diagnostic range requires a parent commit.");
      return ["", headSha];
    }
    detail("scope", "workflow_dispatch uses HEAD^..HEAD and skips PR metadata/scope declarations.");
    return [parent.stdout.trim(), headSha];
  }

  fail("scope", `Unsupported event: ${EVENT_NAME || "(empty)"}.`);
  return ["", ""];
}

function readGitBlob(revision, path) {
  const result = runGit(["show", `${revision}:${path}`]);
  return result.status === 0 ? result.stdout : null;
}

function changedFiles(baseSha, headSha) {
  const tokens = runGit(
    ["diff", "--name-status", "-z", "--diff-filter=AMRDC", baseSha, headSha],
    true,
  ).stdout.split("\0");
  if (tokens.at(-1) === "") tokens.pop();

  const entries = [];
  for (let index = 0; index < tokens.length; ) {
    const status = tokens[index++];
    if (status.startsWith("R") || status.startsWith("C")) {
      const oldPath = normalizePath(tokens[index++]);
      const newPath = normalizePath(tokens[index++]);
      entries.push({ status, path: newPath, oldPath, newPath, display: `${oldPath} -> ${newPath}` });
    } else {
      const path = normalizePath(tokens[index++]);
      entries.push({ status, path, display: path });
    }
  }
  return entries;
}

function validateDiff(baseSha, headSha, pass, fail) {
  const result = runGit(["diff", "--check", baseSha, headSha]);
  if (result.status === 0) {
    pass("diff integrity", "git diff --check completed without findings.");
  } else {
    fail(
      "diff integrity",
      `git diff --check failed: ${`${result.stdout}\n${result.stderr}`.split(/\r?\n/).filter(Boolean).slice(0, 20).join("; ")}.`,
    );
  }
}

function validateSensitivePaths(entries, pass, fail) {
  const findings = entries
    .filter((entry) => !entry.status.startsWith("D"))
    .filter((entry) => {
      const lower = entry.path.toLowerCase();
      const base = basename(lower);
      const envExample = base.startsWith(".env") && /(example|sample|template|stub|mock)/.test(base);
      return !envExample && SENSITIVE_PATH_PATTERNS.some((pattern) => pattern.test(lower));
    })
    .map((entry) => entry.display);

  if (findings.length > 0) fail("sensitive-file policy", `Blocked sensitive path(s): ${findings.join("; ")}.`);
  else pass("sensitive-file policy", "No high-risk sensitive paths detected.");
}

function addedLines(baseSha, headSha) {
  const diff = runGit(
    ["diff", "--unified=0", "--no-ext-diff", "--no-color", baseSha, headSha],
    true,
  ).stdout.split(/\r?\n/);
  const lines = [];
  let currentFile = null;
  let newLine = null;

  for (const line of diff) {
    if (line.startsWith("+++ ")) {
      const marker = line.slice(4);
      currentFile = marker === "/dev/null" ? null : marker.replace(/^b\//, "");
      continue;
    }
    if (line.startsWith("@@ ")) {
      const match = line.match(/\+(\d+)(?:,(\d+))?/);
      newLine = match ? Number(match[1]) : null;
      continue;
    }
    if (currentFile === null || newLine === null) continue;
    if (line.startsWith("+") && !line.startsWith("+++ ")) {
      lines.push({ path: currentFile, lineNumber: newLine, text: line.slice(1) });
      newLine += 1;
    } else if (!line.startsWith("-")) {
      newLine += 1;
    }
  }
  return lines;
}

function validateSecrets(baseSha, headSha, pass, fail) {
  const findings = [];
  for (const line of addedLines(baseSha, headSha)) {
    const category = detectSecretPattern(line.text);
    if (category) findings.push(`${line.path}:${line.lineNumber} (${category})`);
  }

  if (findings.length > 0) {
    fail("secret scan", `High-confidence secret pattern(s): ${findings.slice(0, 30).join("; ")}.`);
  } else {
    pass("secret scan", "No high-confidence secret patterns detected in added lines.");
  }
}

function extractLinkTarget(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("<") && trimmed.includes(">")) return trimmed.slice(1, trimmed.indexOf(">"));
  return (trimmed.match(/^(.+?)\s+(["']).*\2\s*$/)?.[1] ?? trimmed).trim();
}

function validateMarkdown(entries, pass, fail) {
  const files = entries
    .filter((entry) => !entry.status.startsWith("D") && entry.path.toLowerCase().endsWith(".md"))
    .map((entry) => entry.path);
  if (files.length === 0) {
    pass("Markdown", "No added or modified Markdown files.");
    return;
  }

  const findings = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const linkRe = /!?\[[^\]\n]*\]\(([^)\n]+)\)/g;

  for (const relativeFile of files) {
    let content;
    try {
      const bytes = readFileSync(resolve(ROOT, relativeFile));
      if (bytes.includes(0)) {
        findings.push(`${relativeFile}: contains NUL byte`);
        continue;
      }
      content = decoder.decode(bytes);
    } catch (error) {
      findings.push(`${relativeFile}: invalid UTF-8 or unreadable (${error.name})`);
      continue;
    }

    content.split(/\r?\n/).forEach((line, index) => {
      if (/^(<<<<<<< .+|=======$|>>>>>>> .+)$/.test(line)) {
        findings.push(`${relativeFile}:${index + 1}: conflict marker`);
      }
    });

    for (const match of content.matchAll(linkRe)) {
      const target = extractLinkTarget(match[1]);
      if (!target || target.startsWith("#") || target.startsWith("//")) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;

      const withoutFragment = target.split("#", 1)[0].split("?", 1)[0];
      if (!withoutFragment) continue;
      const decoded = decodeURIComponent(withoutFragment);
      const repoPath = decoded.startsWith("/")
        ? posix.normalize(decoded.slice(1))
        : posix.normalize(posix.join(posix.dirname(relativeFile), decoded));
      const candidate = resolve(ROOT, repoPath);
      const rootPrefix = ROOT.endsWith(sep) ? ROOT : `${ROOT}${sep}`;

      if (candidate !== ROOT && !candidate.startsWith(rootPrefix)) {
        findings.push(`${relativeFile}: local link leaves repository (${target})`);
      } else if (!existsSync(candidate)) {
        findings.push(`${relativeFile}: broken local link (${target})`);
      }
    }
  }

  if (findings.length > 0) {
    fail("Markdown", `Markdown validation failed: ${findings.slice(0, 30).join("; ")}.`);
  } else {
    pass("Markdown", `Validated ${files.length} Markdown file(s).`);
  }
}

function writeSummary({ baseSha, headSha, entries, categories, results, details, failures, qualityImpact }) {
  if (!SUMMARY_PATH) return;
  const escape = (value) => String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
  const rows = Object.keys(results).map(
    (name) => `| ${name} | \`${results[name]}\` | ${escape(details[name].join("; ") || "-")} |`,
  );
  const categoryRows = CATEGORY_ORDER.map(
    (category) => `| ${category} | ${categories.get(category)?.length ?? 0} |`,
  );

  appendFileSync(
    SUMMARY_PATH,
    [
      "### PR Governance",
      "",
      "| Field | Value |",
      "| --- | --- |",
      `| event | \`${EVENT_NAME || "(unknown)"}\` |`,
      `| base SHA | \`${shortSha(baseSha)}\` |`,
      `| head SHA | \`${shortSha(headSha)}\` |`,
      `| files | \`${entries.length}\` |`,
      "",
      "#### Categories",
      "",
      "| Category | Count |",
      "| --- | ---: |",
      ...categoryRows,
      "",
      "#### Validation Results",
      "",
      "| Check | Result | Detail |",
      "| --- | --- | --- |",
      ...rows,
      "",
      "#### Conclusion",
      "",
      failures.length === 0 ? "`PASS`" : "`FAIL`",
      "",
      renderQualityGateImpactSummary(qualityImpact).trimEnd(),
      "",
    ].join("\n"),
    "utf8",
  );
}

export function main() {
  const failures = [];
  const results = {
    "diff integrity": "NOT RUN",
    "sensitive-file policy": "NOT RUN",
    "secret scan": "NOT RUN",
    Markdown: "NOT RUN",
    "quality gate impact": "NOT RUN",
    metadata: "NOT RUN",
    scope: "NOT RUN",
    "architecture decision": "NOT RUN",
  };
  const details = Object.fromEntries(Object.keys(results).map((name) => [name, []]));
  const fail = (section, message) => {
    failures.push({ section, message });
    results[section] = "FAIL";
    details[section].push(message);
  };
  const pass = (section, message) => {
    if (results[section] !== "FAIL") results[section] = "PASS";
    details[section].push(message);
  };
  const detail = (section, message) => details[section].push(message);

  const event = readEvent();
  const [baseSha, headSha] = determineRange(event, fail, detail);
  let entries = [];
  let qualityImpact = null;
  const categories = new Map(CATEGORY_ORDER.map((category) => [category, []]));

  if (baseSha && headSha && ensureCommit(baseSha) && ensureCommit(headSha)) {
    try {
      entries = changedFiles(baseSha, headSha);
    } catch (error) {
      fail("scope", `Cannot build changed-file manifest: ${error.message}`);
    }

    if (entries.length === 0) fail("scope", "The comparison range contains no changed files.");
    entries.forEach((entry) => categories.get(classifyPath(entry.path)).push(entry.display));

    if (entries.length > 0) {
      validateDiff(baseSha, headSha, pass, fail);
      validateSensitivePaths(entries, pass, fail);
      validateSecrets(baseSha, headSha, pass, fail);
      validateMarkdown(entries, pass, fail);

      try {
        qualityImpact = validateQualityGateImpact({ entries, rootDir: ROOT });
        qualityImpact.details.forEach((message) => detail("quality gate impact", message));
        qualityImpact.failures.forEach((message) => fail("quality gate impact", message));
        if (qualityImpact.failures.length === 0) {
          pass("quality gate impact", "Quality gate impact routing and taxonomy validation passed.");
        }
      } catch (error) {
        fail("quality gate impact", `Quality gate impact validation crashed: ${error.message}`);
      }

      if (EVENT_NAME === "pull_request") {
        const trustedDependabot = isTrustedDependabotPullRequest(event);
        const body = event.pull_request?.body ?? "";
        let actionsRealigned = false;

        if (trustedDependabot) {
          pass(
            "metadata",
            "Trusted Dependabot pull request detected; generated PR body metadata accepted.",
          );

          const automation = evaluateDependabotAutomationContract({
            event,
            entries,
            baseSha,
            headSha,
            readBlob: readGitBlob,
          });
          actionsRealigned = automation.realigned === true;

          automation.details.forEach((message) =>
            detail("scope", message),
          );
          automation.failures.forEach((message) =>
            fail("scope", message),
          );

          if (automation.failures.length === 0) {
            pass(
              "scope",
              "Trusted Dependabot scope was inferred from the validated changed-file manifest.",
            );
          }
        } else {
          const missing = REQUIRED_SECTIONS.filter(
            (section) => !sectionPresent(body, section),
          );

          if (!body.trim()) {
            fail("metadata", "PR body is required and cannot be empty.");
          } else if (missing.length > 0) {
            fail(
              "metadata",
              `Missing required section(s): ${missing.join(", ")}.`,
            );
          } else {
            pass("metadata", "Required PR body sections are present.");
          }

          const scope = evaluateScopeContract({
            body,
            categories: entries.map((entry) =>
              classifyPath(entry.path),
            ),
          });

          scope.details.forEach((message) =>
            detail("scope", message),
          );
          scope.failures.forEach((message) =>
            fail("scope", message),
          );

          if (scope.failures.length === 0) {
            pass(
              "scope",
              "Declared scope matches changed files.",
            );
          }
        }

        try {
          const architecture = evaluateArchitectureDecisionContract({
            body,
            entries,
            rootDir: ROOT,
            trustedDependabot,
            verifiedActionsRealignment: actionsRealigned,
          });

          architecture.details.forEach((message) =>
            detail("architecture decision", message),
          );
          architecture.failures.forEach((message) =>
            fail("architecture decision", message),
          );
          if (architecture.status !== "FAIL") {
            results["architecture decision"] = architecture.status;
          }
        } catch (error) {
          fail(
            "architecture decision",
            `Architecture Decision validation crashed: ${error.message}`,
          );
        }
      } else {
        results.metadata = "N/A";
        if (results.scope !== "FAIL") results.scope = "N/A";
        results["architecture decision"] = "N/A";
        detail("metadata", "Skipped for workflow_dispatch.");
        detail("architecture decision", "Skipped for workflow_dispatch.");
      }
    }
  }

  writeSummary({ baseSha, headSha, entries, categories, results, details, failures, qualityImpact });

  if (failures.length > 0) {
    failures.forEach(({ section, message }) =>
      console.error(`::error title=PR Governance ${section}::${message}`),
    );
    return 1;
  }

  if (results["quality gate impact"] === "PASS") {
    console.log("Quality gate impact PASS.");
  }
  console.log("PR Governance passed.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main());
}
