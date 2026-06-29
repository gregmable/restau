const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: '.env.local' });

const images = [
  'IMG_2520.jpeg',
  'IMG_2521.jpeg',
  'IMG_2522.jpeg',
  'IMG_2523.jpeg',
];

async function extractText(imageName) {
  const imagePath = path.join(__dirname, imageName);
  const imageData = fs.readFileSync(imagePath);
  const base64 = imageData.toString('base64');
  const ext = path.extname(imageName).slice(1).toLowerCase();
  const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${base64}` },
            },
            {
              type: 'text',
              text: 'Please transcribe all text visible in this image exactly as it appears, preserving formatting where possible. If there is no text, describe the image briefly.',
            },
          ],
        },
      ],
      max_tokens: 4096,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`GROQ API error for ${imageName}: ${err}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

async function main() {
  for (const image of images) {
    const baseName = path.basename(image, path.extname(image));
    const outFile = `${baseName}.txt`;
    console.log(`Processing ${image}...`);
    try {
      const text = await extractText(image);
      fs.writeFileSync(outFile, text, 'utf8');
      console.log(`  -> Saved to ${outFile}`);
    } catch (err) {
      console.error(`  -> Failed: ${err.message}`);
    }
  }
}

main();
