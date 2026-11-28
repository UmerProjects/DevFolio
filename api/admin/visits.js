// Admin-only: returns the latest visits for the /admin dashboard.
// Auth: "Authorization: Bearer <ADMIN_PASSWORD>" (ADMIN_PASSWORD is a Vercel env var).
const crypto = require('crypto');
const { isConfigured, pipeline, command, hashToObject } = require('../_lib/redis');

const MAX_FAILS = 10;
const LOCK_SECONDS = 15 * 60;

function header(req, name) {
	const v = req.headers[name];
	return String((Array.isArray(v) ? v[0] : v) || '');
}

function sameSecret(a, b) {
	const ha = crypto.createHash('sha256').update(String(a)).digest();
	const hb = crypto.createHash('sha256').update(String(b)).digest();
	return crypto.timingSafeEqual(ha, hb);
}

module.exports = async (req, res) => {
	res.setHeader('Cache-Control', 'no-store');
	res.setHeader('X-Robots-Tag', 'noindex, nofollow');
	if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });

	const password = process.env.ADMIN_PASSWORD;
	if (!password) {
		return res.status(500).json({ error: 'ADMIN_PASSWORD is not set. Add it in Vercel → Settings → Environment Variables, then redeploy.' });
	}
	if (!isConfigured()) {
		return res.status(500).json({ error: 'No database connected. In Vercel → Storage, create an "Upstash for Redis" database, connect it to this project, then redeploy.' });
	}

	try {
		// Lock out an IP for 15 minutes after 10 wrong passwords.
		const ip = (header(req, 'x-forwarded-for').split(',')[0] || header(req, 'x-real-ip') || 'unknown').trim();
		const failKey = `authfail:${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
		const fails = Number(await command('GET', failKey)) || 0;
		if (fails >= MAX_FAILS) {
			return res.status(429).json({ error: 'Too many wrong attempts. Try again in 15 minutes.' });
		}

		const auth = header(req, 'authorization');
		const given = auth.startsWith('Bearer ') ? auth.slice(7) : '';
		if (!given || !sameSecret(given, password)) {
			await pipeline([
				['INCR', failKey],
				['EXPIRE', failKey, LOCK_SECONDS]
			]);
			return res.status(401).json({ error: 'Wrong password.' });
		}

		const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 500));
		const [ids, total] = await pipeline([
			['ZREVRANGE', 'visits', 0, limit - 1],
			['ZCARD', 'visits']
		]);

		const rawVisits = await pipeline((ids || []).map((id) => ['HGETALL', `visit:${id}`]));
		const visits = rawVisits
			.map((arr, i) => {
				const v = hashToObject(arr);
				return {
					...v,
					id: ids[i],
					ts: Number(v.ts) || 0,
					duration: Number(v.duration) || 0,
					scroll: Number(v.scroll) || 0
				};
			})
			.filter((v) => v.ts);

		const vids = [...new Set(visits.map((v) => v.vid).filter(Boolean))];
		const rawVisitors = await pipeline(vids.map((vid) => ['HGETALL', `visitor:${vid}`]));
		const visitors = {};
		vids.forEach((vid, i) => {
			const o = hashToObject(rawVisitors[i]);
			visitors[vid] = {
				count: Number(o.count) || 0,
				first: Number(o.first) || 0,
				last: Number(o.last) || 0,
				name: o.name || '',
				email: o.email || ''
			};
		});

		return res.status(200).json({ total: Number(total) || 0, visits, visitors, generatedAt: Date.now() });
	} catch (err) {
		console.error('admin/visits failed:', err);
		return res.status(500).json({ error: 'Could not read visits from the database.' });
	}
};
