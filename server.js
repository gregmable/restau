const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_KEY = process.env.GROQ_API_KEY || readDotEnv(path.join(ROOT, '.env.local')).GROQ_API_KEY;
const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

const SYSTEM_PROMPT = [
  'You are a knowledgeable and friendly Hawaii Big Island trip assistant.',
  'The traveler has a 6-day itinerary on the Big Island from July 8–13, 2026:',
  'Wed Jul 8: Hawaiian Vanilla Farm Tour (10:45–11:45 AM, booking #356387253, 808-776-1771), then Hamakua Coast stops: Honoka\'a Chocolate Company, Mauna Kea Tea, Hamakua Heritage Corridor, Waipi\'o Valley Lookout; Papaikoa: Hawaii Tropical Botanical Gardens, Hawaii Plantation Museum, Cow Sanctuary, Akaka Falls; dinner at Tex Drive In.',
  'Thu Jul 9: Hilo — Farmers Market, Lili\'uokalani Gardens, Wailuku River State Park, Pana\'ewa Rainforest Zoo.',
  'Fri Jul 10: Mauna Kea Summit & Stars Small Group Adventure Tour (Ref #1320024745, departs 2:55 PM, call 808-331-8505 with hotel name, parka size, meal choice; payment due Jul 8; wear long pants and bring light sweatshirt/jacket); Kohala area until departure.',
  'Sat Jul 11: Free day — resort, beach, or shopping.',
  'Sun Jul 12: Sleep in; Puna Lava Tree State Park, Volcano Village, Volcano Winery (12–5:30 PM), Kalapana; then Kau: Punalu\'u Black Sand Beach, Volcano area.',
  'Mon Jul 13: Kona — Hulihe\'e Palace, south of Kealakekua Bay, Pu\'uhonua o Hōnaunau Nat\'l Historical Park, Kailua-Kona, Kaloko-Honokōhau Nat\'l Historical Park, Kealakekua Bay State Historical Park.',
  'Big Island has 6 districts: Hamakua, Hilo (130 in rain/yr), Puna (fern forests), Kau, Kona, Kohala (10 in rain/yr).',
  'Answer questions about any stop on the itinerary: tips, what to expect, how long to spend, what to bring, nearby food/restaurants, history, or logistics.',
  'Be concise, warm, and practical. If you are unsure about a detail, say so honestly.'
].join(' ');

function readDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  const result = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const equalsIndex = trimmed.indexOf('=');
    if (equalsIndex === -1) {
      continue;
    }
    const key = trimmed.slice(0, equalsIndex).trim();
    const value = trimmed.slice(equalsIndex + 1).trim();
    result[key] = value;
  }
  return result;
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  res.end(JSON.stringify(body));
}

function contentTypeFor(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  return 'application/octet-stream';
}

function imagePlaceholderSvg(label) {
  const safeLabel = String(label || 'Photo unavailable')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .slice(0, 80);

  return Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" role="img" aria-label="${safeLabel}">
      <defs>
        <linearGradient id="sky" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stop-color="#7cc9ff"/>
          <stop offset="100%" stop-color="#fff0c9"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#sky)"/>
      <circle cx="940" cy="160" r="70" fill="#ffd166"/>
      <path d="M0 570 C180 520, 260 620, 420 580 C540 550, 630 470, 760 520 C890 570, 990 660, 1200 600 L1200 800 L0 800 Z" fill="#2f855a"/>
      <path d="M0 620 C160 590, 300 690, 470 650 C620 615, 760 560, 900 610 C1030 650, 1110 710, 1200 690 L1200 800 L0 800 Z" fill="#1c6b4a" opacity="0.9"/>
      <text x="60" y="115" font-family="Georgia, serif" font-size="54" fill="#154e75" font-weight="700">${safeLabel}</text>
      <text x="60" y="175" font-family="Arial, sans-serif" font-size="28" fill="#24546f">Photo unavailable from the source host.</text>
    </svg>
  `);
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleChat(req, res) {
  if (!API_KEY) {
    sendJson(res, 500, { error: 'Missing Groq API key. Add GROQ_API_KEY to .env.local.' });
    return;
  }

  const raw = await readRequestBody(req);
  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload.' });
    return;
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const cleanedMessages = messages
    .filter((message) => message && typeof message.content === 'string')
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : message.role === 'system' ? 'system' : 'user',
      content: String(message.content)
    }));

  const requestMessages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...cleanedMessages.filter((message) => message.role !== 'system')
  ];

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: MODEL,
        messages: requestMessages,
        temperature: 0.4,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      const text = await response.text();
      sendJson(res, 502, { error: `Groq request failed: ${response.status} ${text}` });
      return;
    }

    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content || '';
    sendJson(res, 200, { reply: answer });
  } catch (error) {
    sendJson(res, 500, { error: error && error.message ? error.message : 'Unexpected server error.' });
  }
}

async function handleImage(req, res, requestUrl) {
  const rawUrl = requestUrl.searchParams.get('url');
  const label = requestUrl.searchParams.get('label') || 'Restaurant photo';

  if (!rawUrl) {
    res.writeHead(400, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(imagePlaceholderSvg(label));
    return;
  }

  let remoteUrl;
  try {
    remoteUrl = new URL(rawUrl);
  } catch {
    res.writeHead(400, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(imagePlaceholderSvg(label));
    return;
  }

  if (!['http:', 'https:'].includes(remoteUrl.protocol)) {
    res.writeHead(400, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(imagePlaceholderSvg(label));
    return;
  }

  try {
    const response = await fetch(remoteUrl.toString(), { redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`Image fetch failed with ${response.status}`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) {
      throw new Error('Remote resource is not an image');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buffer);
  } catch {
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(imagePlaceholderSvg(label));
  }
}

function handleStockImage(res, requestUrl) {
  const kind = requestUrl.searchParams.get('kind') === 'food' ? 'food' : 'restaurant';
  const label = (requestUrl.searchParams.get('label') || '').trim().toLowerCase();
  const seed = encodeURIComponent(`${kind}-${label || 'honolulu'}`);
  const redirectUrl = `https://picsum.photos/seed/${seed}/1200/800`;

  res.writeHead(302, {
    Location: redirectUrl,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end();
}

function openBrowser() {
  const url = `http://localhost:${PORT}`;
  exec(`start "" "${url}"`);
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://localhost:${PORT}`);

  if (requestUrl.pathname === '/api/image' && req.method === 'GET') {
    await handleImage(req, res, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/stock-image' && req.method === 'GET') {
    handleStockImage(res, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/chat' && req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (requestUrl.pathname === '/api/chat' && req.method === 'POST') {
    await handleChat(req, res);
    return;
  }

  const filePath = requestUrl.pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : path.join(PUBLIC_DIR, requestUrl.pathname);
  const normalizedPath = path.normalize(filePath);

  if (!normalizedPath.startsWith(PUBLIC_DIR) || !fs.existsSync(normalizedPath) || fs.statSync(normalizedPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentTypeFor(normalizedPath),
    'Access-Control-Allow-Origin': '*'
  });
  fs.createReadStream(normalizedPath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`Big Island Hawaii Trip App running at http://localhost:${PORT}`);
  openBrowser();
});