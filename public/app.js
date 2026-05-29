const messages = document.getElementById('messages');
const prompt = document.getElementById('prompt');
const composer = document.getElementById('composer');
const send = document.getElementById('send');
const quickActions = document.querySelectorAll('[data-prompt]');
const apiBase = 'http://localhost:3000';

const conversation = [];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderRichText(value) {
  const source = String(value);
  const imagePattern = /!\[([^\]]*)\]\((https?:\/\/[^\n)]+)(?:\)|$)/g;
  const images = [...source.matchAll(imagePattern)].map((match) => ({
    altText: match[1] || 'Restaurant photo',
    imageUrl: match[2].trim()
  }));

  const hasRestaurantPhoto = images.some(({ altText }) => /restaurant/i.test(altText));
  const hasFoodPhoto = images.some(({ altText }) => /food|dish|sushi|roll|omakase/i.test(altText));

  if (!hasRestaurantPhoto) {
    images.push({
      altText: 'Restaurant photo',
      imageUrl: '/api/stock-image?kind=restaurant&label=Restaurant%20photo'
    });
  }

  if (!hasFoodPhoto) {
    images.push({
      altText: 'Food photo',
      imageUrl: '/api/stock-image?kind=food&label=Food%20photo'
    });
  }

  let html = escapeHtml(source.replace(imagePattern, '').trim());
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  const textHtml = html.replace(/\n/g, '<br>');
  if (images.length === 0) {
    return textHtml;
  }

  const galleryHtml = images.map(({ altText, imageUrl }) => {
    const safeAlt = escapeHtml(altText);
    const fallbackKind = /food|dish|sushi|roll|omakase/i.test(altText) ? 'food' : 'restaurant';
    const renderedImageUrl = `/api/stock-image?kind=${fallbackKind}&label=${encodeURIComponent(altText)}`;
    return `<figure class="media"><img src="${renderedImageUrl}" alt="${safeAlt}" loading="lazy"><figcaption>${safeAlt}</figcaption></figure>`;
  }).join('');

  return `${textHtml ? `<div class="answer-text">${textHtml}</div>` : ''}<div class="photo-gallery">${galleryHtml}</div>`;
}

function renderLinkList(ratings = []) {
  if (!Array.isArray(ratings) || ratings.length === 0) {
    return '<span>Not available</span>';
  }

  return ratings.map(({ label, url }) => {
    if (!url) {
      return `<span>${escapeHtml(label || 'Link')}</span>`;
    }
    const safeLabel = escapeHtml(label || 'Link');
    const safeUrl = escapeHtml(url);
    return `<a href="${safeUrl}" target="_blank" rel="noreferrer">${safeLabel}</a>`;
  }).join(', ');
}

function renderRestaurantCards(payload) {
  const restaurants = Array.isArray(payload?.restaurants) ? payload.restaurants : [];
  if (!restaurants.length) {
    return renderRichText(payload?.summary || 'No restaurants were returned.');
  }

  const summaryHtml = payload.summary ? `<div class="answer-text">${renderRichText(payload.summary)}</div>` : '';
  const bestFitHtml = payload.bestFit ? `<div class="best-fit"><strong>Best Fit:</strong> ${escapeHtml(payload.bestFit)}</div>` : '';

  const cardsHtml = restaurants.map((restaurant, index) => {
    const menuHighlights = Array.isArray(restaurant.menuHighlights) ? restaurant.menuHighlights : [];
    const ratings = Array.isArray(restaurant.ratings) ? restaurant.ratings : [];
    const menuHtml = menuHighlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
    const restaurantPhoto = `/api/stock-image?kind=restaurant&label=${encodeURIComponent(restaurant.name || `Restaurant ${index + 1}`)}`;
    const foodPhoto = `/api/stock-image?kind=food&label=${encodeURIComponent(restaurant.name || `Restaurant ${index + 1}`)}`;

    return `
      <article class="restaurant-card">
        <div class="restaurant-card__header">
          <div>
            <div class="restaurant-card__index">${index + 1}</div>
            <h2>${escapeHtml(restaurant.name || `Restaurant ${index + 1}`)}</h2>
          </div>
          <div class="restaurant-card__price">${escapeHtml(restaurant.averagePrice || 'Price not available')}</div>
        </div>
        <div class="restaurant-card__body">
          <div class="restaurant-card__meta"><strong>Location:</strong> ${escapeHtml(restaurant.location || 'Location not available')}</div>
          <div class="restaurant-card__meta"><strong>Reservations:</strong> ${escapeHtml(restaurant.reservation || 'Not available')}</div>
          <div class="restaurant-card__meta"><strong>Ratings:</strong> ${renderLinkList(ratings)}</div>
          <div class="restaurant-card__meta"><strong>Menu highlights:</strong></div>
          <ul class="restaurant-card__menu">${menuHtml}</ul>
          <div class="photo-gallery">
            <figure class="media"><img src="${restaurantPhoto}" alt="${escapeHtml(restaurant.name || 'Restaurant')} restaurant photo" loading="lazy"><figcaption>${escapeHtml(restaurant.name || 'Restaurant')} restaurant photo</figcaption></figure>
            <figure class="media"><img src="${foodPhoto}" alt="${escapeHtml(restaurant.name || 'Restaurant')} food photo" loading="lazy"><figcaption>${escapeHtml(restaurant.name || 'Restaurant')} food photo</figcaption></figure>
          </div>
        </div>
      </article>`;
  }).join('');

  return `${summaryHtml}${bestFitHtml}<div class="restaurant-list">${cardsHtml}</div>`;
}

function addMessage(role, text, pending = false) {
  const bubble = document.createElement('div');
  bubble.className = `bubble ${role}`;
  bubble.innerHTML = text;
  if (pending) {
    bubble.dataset.pending = 'true';
  }
  messages.appendChild(bubble);
  messages.scrollTop = messages.scrollHeight;
  return bubble;
}

function setBusy(isBusy) {
  send.disabled = isBusy;
  prompt.disabled = isBusy;
  send.textContent = isBusy ? 'Thinking...' : 'Send';
}

async function submit() {
  const text = prompt.value.trim();
  if (!text) {
    return;
  }

  prompt.value = '';
  conversation.push({ role: 'user', content: text });
  addMessage('user', renderRichText(text));
  const pendingBubble = addMessage('assistant', 'Thinking...', true);
  setBusy(true);

  try {
    const response = await fetch(`${apiBase}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: conversation })
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || 'Request failed.');
    }

    conversation.push({ role: 'assistant', content: JSON.stringify(payload) });
    pendingBubble.innerHTML = renderRestaurantCards(payload);
    pendingBubble.dataset.pending = 'false';
  } catch (error) {
    pendingBubble.textContent = error.message || 'Something went wrong.';
  } finally {
    setBusy(false);
    prompt.focus();
  }
}

composer.addEventListener('submit', (event) => {
  event.preventDefault();
  submit();
});

prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    submit();
  }
});

quickActions.forEach((button) => {
  button.addEventListener('click', () => {
    prompt.value = button.getAttribute('data-prompt') || '';
    prompt.focus();
  });
});

addMessage('system', 'The chat is ready. Ask for Honolulu dining recommendations.');
prompt.focus();