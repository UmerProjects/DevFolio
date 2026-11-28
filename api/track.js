// Records portfolio visits for the admin dashboard (/admin).
// POST { type: "view", vid, visitId, ... }   -> logs a new visit
// POST { type: "leave", visitId, duration, scroll } -> updates time on page / scroll depth
const crypto = require('crypto');
const { isConfigured, pipeline, command } = require('./_lib/redis');
const { cleanTag, detectSource, parseUA } = require('./_lib/parse');

const ID_RE = /^[a-z0-9]{8,32}$/i;
const DAY = 60 * 60 * 24;
const VISIT_TTL = 90 * DAY; // visits are kept for 90 days
const VISITOR_TTL = 365 * DAY;
const MAX_VISITS = 5000;
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|curl|wget|python|axios|node-fetch/i;

function header(req, name) {
	const v = req.headers[name];
	return String((Array.isArray(v) ? v[0] : v) || '');
}

function decode(s) {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}

function readBody(req) {
	let b = req.body;
	if (Buffer.isBuffer(b)) b = b.toString('utf8');
	if (typeof b === 'string') {
		try {
			b = JSON.parse(b);
		} catch {
			b = null;
		}
	}
	return b && typeof b === 'object' ? b : {};
}

const text = (v, max) => String(v == null ? '' : v).slice(0, max);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

module.exports = async (req, res) => {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'POST') return res.status(405).end();
	if (!isConfigured()) return res.status(204).end();

	const ua = header(req, 'user-agent');
	if (!ua || BOT_RE.test(ua)) return res.status(204).end();

	const body = readBody(req);
	const visitId = text(body.visitId, 32);
	if (!ID_RE.test(visitId)) return res.status(400).end();
	const visitKey = `visit:${visitId}`;

	try {
		if (body.type === 'leave') {
			if (await command('EXISTS', visitKey)) {
				const duration = clamp(Math.round(Number(body.duration) || 0), 0, 6 * 3600);
				const scroll = clamp(Math.round(Number(body.scroll) || 0), 0, 100);
				await command('HSET', visitKey, 'duration', duration, 'scroll', scroll);
			}
			return res.status(204).end();
		}

		const vid = text(body.vid, 32);
		if (!ID_RE.test(vid)) return res.status(400).end();

		// Skip duplicates, and cap each IP at 60 new visits per 10 minutes so the log can't be flooded.
		const ip = (header(req, 'x-forwarded-for').split(',')[0] || header(req, 'x-real-ip') || 'unknown').trim();
		const rateKey = `rate:${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
		const [exists, hits] = await pipeline([
			['EXISTS', visitKey],
			['INCR', rateKey],
			['EXPIRE', rateKey, 600]
		]);
		if (exists || Number(hits) > 60) return res.status(204).end();

		const now = Date.now();
		const { source, via } = detectSource({
			tag: body.src,
			referrer: body.ref,
			ua,
			host: header(req, 'host'),
			fbclid: Boolean(body.fbclid)
		});
		const device = parseUA(ua);

		// Location comes from Vercel's edge network (approximate, based on IP). The IP itself is not stored.
		const fields = {
			ts: now,
			vid,
			source,
			via,
			ref: text(body.ref, 300),
			path: text(body.path, 200),
			campaign: cleanTag(body.campaign),
			country: text(header(req, 'x-vercel-ip-country'), 2),
			region: text(decode(header(req, 'x-vercel-ip-country-region')), 60),
			city: text(decode(header(req, 'x-vercel-ip-city')), 80),
			device: device.device,
			os: device.os,
			browser: device.browser,
			model: device.model,
			lang: text(body.lang, 20),
			screen: text(body.screen, 20),
			tz: text(body.tz, 60),
			duration: 0,
			scroll: 0
		};
		const flat = Object.entries(fields).flatMap(([k, v]) => [k, v]);
		const visitorKey = `visitor:${vid}`;

		await pipeline([
			['HSET', visitKey, ...flat],
			['EXPIRE', visitKey, VISIT_TTL],
			['ZADD', 'visits', now, visitId],
			['ZREMRANGEBYRANK', 'visits', 0, -(MAX_VISITS + 1)],
			['ZREMRANGEBYSCORE', 'visits', '-inf', now - VISIT_TTL * 1000],
			['HSETNX', visitorKey, 'first', now],
			['HSET', visitorKey, 'last', now],
			['HINCRBY', visitorKey, 'count', 1],
			['EXPIRE', visitorKey, VISITOR_TTL]
		]);
		return res.status(204).end();
	} catch (err) {
		console.error('track failed:', err);
		return res.status(204).end();
	}
};
