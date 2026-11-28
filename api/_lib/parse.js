// Works out where a visit came from and what device it was on,
// using only what the browser sends: the user agent, the referrer and the ?ref= tag.

// Short tags you can put in links (?ref=ig) mapped to one canonical name.
const TAG_ALIASES = {
	ig: 'instagram',
	insta: 'instagram',
	instagram: 'instagram',
	fb: 'facebook',
	facebook: 'facebook',
	li: 'linkedin',
	linkedin: 'linkedin',
	gh: 'github',
	github: 'github',
	x: 'twitter',
	tw: 'twitter',
	twitter: 'twitter',
	wa: 'whatsapp',
	whatsapp: 'whatsapp',
	yt: 'youtube',
	youtube: 'youtube',
	tt: 'tiktok',
	tiktok: 'tiktok',
	snap: 'snapchat',
	snapchat: 'snapchat',
	resume: 'cv',
	cv: 'cv',
	mail: 'email',
	email: 'email'
};

// In-app browsers announce themselves in the user agent.
const IN_APP = [
	[/Instagram/i, 'instagram', 'Instagram app'],
	[/FBAN|FBAV|FB_IAB|FBIOS|FB4A/, 'facebook', 'Facebook app'],
	[/LinkedInApp/i, 'linkedin', 'LinkedIn app'],
	[/musical_ly|BytedanceWebview|TikTok|trill_/i, 'tiktok', 'TikTok app'],
	[/Snapchat/i, 'snapchat', 'Snapchat app'],
	[/Pinterest/i, 'pinterest', 'Pinterest app'],
	[/\bTwitter\b/i, 'twitter', 'X / Twitter app']
];

const REFERRER_HOSTS = [
	[/(^|\.)instagram\.com$|instagram/, 'instagram'],
	[/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'],
	[/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
	[/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'twitter'],
	[/(^|\.)github\.(com|io)$/, 'github'],
	[/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
	[/(^|\.)tiktok\.com$/, 'tiktok'],
	[/whatsapp/, 'whatsapp'],
	[/(^|\.)google\.[a-z.]+$|googlequicksearchbox/, 'google'],
	[/(^|\.)bing\.com$/, 'bing'],
	[/(^|\.)duckduckgo\.com$/, 'duckduckgo']
];

function cleanTag(value) {
	return String(value || '')
		.toLowerCase()
		.trim()
		.replace(/\s+/g, '-')
		.replace(/[^a-z0-9_-]/g, '')
		.slice(0, 40);
}

function inAppOf(ua) {
	for (const [re, source, label] of IN_APP) if (re.test(ua)) return { source, label };
	return null;
}

function hostOf(url) {
	try {
		return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
	} catch {
		return '';
	}
}

// via: "link" = ?ref= tag, "app" = in-app browser, "referrer" = previous site, "none" = unknown
function detectSource({ tag, referrer, ua = '', host = '', fbclid = false }) {
	const t = cleanTag(tag);
	if (t) return { source: TAG_ALIASES[t] || t, via: 'link' };

	const app = inAppOf(ua);
	if (app) return { source: app.source, via: 'app' };

	const refHost = hostOf(referrer);
	const ownHost = String(host).replace(/:\d+$/, '').replace(/^www\./, '').toLowerCase();
	if (refHost) {
		if (refHost === ownHost) return { source: 'internal', via: 'referrer' };
		for (const [re, source] of REFERRER_HOSTS) if (re.test(refHost)) return { source, via: 'referrer' };
		return { source: refHost.slice(0, 60), via: 'referrer' };
	}

	// Meta adds ?fbclid= to links clicked inside Instagram/Facebook.
	if (fbclid) return { source: 'meta', via: 'link' };
	return { source: 'direct', via: 'none' };
}

function parseUA(ua = '') {
	let os = 'Other';
	let m;
	if (/iPhone|iPad|iPod/.test(ua)) {
		m = ua.match(/OS (\d+)[_.](\d+)/);
		os = m ? `iOS ${m[1]}.${m[2]}` : 'iOS';
	} else if (/Android/.test(ua)) {
		m = ua.match(/Android (\d+(?:\.\d+)?)/);
		os = m ? `Android ${m[1]}` : 'Android';
	} else if (/Windows NT/.test(ua)) os = 'Windows';
	else if (/CrOS/.test(ua)) os = 'ChromeOS';
	else if (/Macintosh|Mac OS X/.test(ua)) os = 'macOS';
	else if (/Linux/.test(ua)) os = 'Linux';

	let device = 'desktop';
	if (/iPad|Tablet/i.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) device = 'tablet';
	else if (/Mobi|iPhone|iPod|Android/.test(ua)) device = 'mobile';

	const app = inAppOf(ua);
	let browser = 'Other';
	if (app) browser = app.label;
	else if (/Edg(A|iOS)?\//.test(ua)) browser = 'Edge';
	else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
	else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
	else if (/CriOS|Chrome\//.test(ua)) browser = 'Chrome';
	else if (/FxiOS|Firefox\//.test(ua)) browser = 'Firefox';
	else if (/Safari/.test(ua) && /Version\//.test(ua)) browser = 'Safari';

	// Phone model, when the user agent includes it (Instagram/Facebook apps and older Android browsers do).
	let model = '';
	if ((m = ua.match(/Instagram [\d.]+ Android \([^;]*;[^;]*;[^;]*;\s*([^;]+);\s*([^;]+);/))) {
		model = `${m[1].trim()} ${m[2].trim()}`;
	} else if ((m = ua.match(/Instagram [\d.]+ \(((?:iPhone|iPad)[\d,]+)/))) {
		model = m[1];
	} else if ((m = ua.match(/FBDV\/([^;\]]+)/))) {
		model = m[1].trim();
	} else if ((m = ua.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/))) {
		const candidate = m[1].trim();
		if (candidate && candidate !== 'K' && !/^[a-z]{2}[-_][a-z]{2}$/i.test(candidate)) model = candidate;
	}

	return { os, device, browser, model: model.slice(0, 60) };
}

module.exports = { cleanTag, detectSource, parseUA };
