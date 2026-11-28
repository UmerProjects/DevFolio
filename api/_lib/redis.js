// Minimal Upstash Redis REST client (no npm dependency).
// Reads the env vars that Vercel's "Upstash for Redis" integration creates
// (KV_REST_API_URL / KV_REST_API_TOKEN), or the ones Upstash gives you directly
// (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).
// Files in /api that start with "_" are not deployed as endpoints.

function config() {
	const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
	const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
	return { url: url.replace(/\/+$/, ''), token };
}

function isConfigured() {
	const { url, token } = config();
	return Boolean(url && token);
}

// Runs several commands in one HTTP round trip. Returns each command's result.
async function pipeline(commands) {
	if (!commands.length) return [];
	const { url, token } = config();
	const res = await fetch(`${url}/pipeline`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(commands.map((cmd) => cmd.map((arg) => String(arg))))
	});
	if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
	const out = await res.json();
	return out.map((r) => {
		if (r && r.error) throw new Error(r.error);
		return r ? r.result : null;
	});
}

async function command(...args) {
	const [result] = await pipeline([args]);
	return result;
}

// HGETALL comes back as [field, value, field, value, ...].
function hashToObject(arr) {
	const obj = {};
	if (!Array.isArray(arr)) return obj;
	for (let i = 0; i + 1 < arr.length; i += 2) obj[arr[i]] = arr[i + 1];
	return obj;
}

module.exports = { isConfigured, pipeline, command, hashToObject };
